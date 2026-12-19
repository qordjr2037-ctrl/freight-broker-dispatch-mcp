'use strict';

const VERSION = '1.0.0';

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function haversineMiles(lat1, lon1, lat2, lon2) {
  const R = 3958.7613;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Audit a freight rate confirmation / load tender.
 */
function auditRateConfirmation(input = {}) {
  const findings = [];
  const add = (severity, code, message) => findings.push({ severity, code, message });

  const loadId = String(input.load_id || 'UNSPECIFIED').trim();
  const mcNumber = String(input.mc_number || '').trim();
  const dotNumber = String(input.dot_number || '').trim();
  const carrierEmail = String(input.carrier_email || '').trim().toLowerCase();
  const equipment = String(input.equipment || 'Dry Van').trim();
  const miles = Number(input.miles || 0);
  const linehaul = Number(input.linehaul_usd || 0);
  const fuel = Number(input.fuel_surcharge_usd || 0);
  const accessorials = Number(input.accessorials_usd || 0);
  const statedTotal = input.stated_total_usd != null ? Number(input.stated_total_usd) : null;
  const customerRate = input.customer_rate_usd != null ? Number(input.customer_rate_usd) : null;
  const weightLbs = Number(input.weight_lbs || 0);
  const reeferTempF = input.reefer_temp_f != null ? Number(input.reefer_temp_f) : null;
  const clausesText = String(input.clauses_text || '').toLowerCase();

  // 1. Authority validation
  if (!mcNumber || !/^(mc[-\s]?)?\d{5,7}$/i.test(mcNumber)) {
    add('HIGH', 'INVALID_MC', 'MC number missing or malformed (expected 5-7 digits). Verify FMCSA SAFER before tender.');
  }
  if (!dotNumber || !/^(dot[-\s]?)?\d{5,8}$/i.test(dotNumber)) {
    add('MEDIUM', 'INVALID_DOT', 'USDOT number missing or malformed.');
  }

  // 2. Free email / double-brokering signal
  const freeDomains = ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'aol.com', 'proton.me', 'icloud.com'];
  const emailDomain = carrierEmail.includes('@') ? carrierEmail.split('@')[1] : '';
  if (!carrierEmail) {
    add('MEDIUM', 'MISSING_CARRIER_EMAIL', 'Carrier dispatch email is missing.');
  } else if (freeDomains.includes(emailDomain)) {
    add('HIGH', 'FREE_EMAIL_DOMAIN', `Carrier uses free email domain (${emailDomain}). Elevated double-brokering risk — verify against FMCSA SAFER email.`);
  }

  // 3. Rate math & RPM
  const computedTotal = round2(linehaul + fuel + accessorials);
  if (miles <= 0) {
    add('HIGH', 'MISSING_MILES', 'Loaded miles must be > 0 to compute RPM and transit feasibility.');
  }
  if (statedTotal != null && Math.abs(statedTotal - computedTotal) > 0.01) {
    add('HIGH', 'TOTAL_MISMATCH', `Stated total ($${statedTotal.toFixed(2)}) != linehaul+fuel+accessorials ($${computedTotal.toFixed(2)}).`);
  }

  const carrierRpm = miles > 0 ? round2(computedTotal / miles) : 0;
  if (miles > 0 && carrierRpm < 1.35) {
    add('MEDIUM', 'SUSPICIOUSLY_LOW_RPM', `Carrier RPM is $${carrierRpm.toFixed(2)}/mi (< $1.35/mi). Verify lane rate or watch for double-brokering bait.`);
  } else if (miles > 0 && carrierRpm > 6.5) {
    add('MEDIUM', 'HIGH_RPM_ALERT', `Carrier RPM is $${carrierRpm.toFixed(2)}/mi (> $6.50/mi). Confirm expedited/specialized rate approval.`);
  }

  let grossMarginUsd = null;
  let grossMarginPct = null;
  if (customerRate != null && customerRate > 0) {
    grossMarginUsd = round2(customerRate - computedTotal);
    grossMarginPct = round2((grossMarginUsd / customerRate) * 100);
    if (grossMarginUsd < 0) {
      add('HIGH', 'NEGATIVE_MARGIN', `Load is underwater by $${Math.abs(grossMarginUsd).toFixed(2)} (${grossMarginPct}%).`);
    } else if (grossMarginPct < 10) {
      add('MEDIUM', 'THIN_MARGIN', `Gross margin is ${grossMarginPct}% ($${grossMarginUsd.toFixed(2)}), below 10% brokerage target.`);
    }
  }

  // 4. Equipment & weight checks
  if (weightLbs > 45000) {
    add('HIGH', 'OVERWEIGHT_RISK', `Commodity weight ${weightLbs.toLocaleString()} lbs exceeds standard 45,000 lb legal payload.`);
  }
  if (/reefer|refrigerated/i.test(equipment) && reeferTempF == null) {
    add('HIGH', 'MISSING_REEFER_TEMP', 'Reefer load missing continuous/cycle temperature setpoint (°F).');
  }

  // 5. Required accessorial & compliance clauses
  const requiredClauses = [
    ['detention', 'MISSING_DETENTION_CLAUSE', 'No detention rate/free-time policy in rate confirmation text.'],
    ['tonu', 'MISSING_TONU_CLAUSE', 'No TONU (Truck Order Not Used) policy specified.'],
    ['double broker', 'MISSING_NO_DOUBLE_BROKER', 'No explicit anti-double-brokering / re-brokering prohibition clause.'],
    ['pod', 'MISSING_POD_DEADLINE', 'No signed POD (Proof of Delivery) submission deadline (e.g., 24-48h) stated.']
  ];
  if (clausesText.length > 0) {
    for (const [kw, code, msg] of requiredClauses) {
      if (!clausesText.includes(kw)) {
        add('LOW', code, msg);
      }
    }
  } else {
    add('MEDIUM', 'EMPTY_CLAUSES', 'Rate confirmation terms/clauses text not provided for compliance scan.');
  }

  const highCount = findings.filter(f => f.severity === 'HIGH').length;
  const medCount = findings.filter(f => f.severity === 'MEDIUM').length;
  const riskScore = Math.min(100, highCount * 30 + medCount * 12 + findings.filter(f => f.severity === 'LOW').length * 4);
  const verdict = highCount > 0 ? 'HOLD_BEFORE_TENDER' : medCount > 1 ? 'REVIEW_RECOMMENDED' : 'READY_TO_TENDER';

  return {
    version: VERSION,
    load_id: loadId,
    verdict,
    risk_score: riskScore,
    computed_total_usd: computedTotal,
    carrier_rpm: carrierRpm,
    gross_margin_usd: grossMarginUsd,
    gross_margin_pct: grossMarginPct,
    counts: {
      high: highCount,
      medium: medCount,
      low: findings.filter(f => f.severity === 'LOW').length
    },
    findings
  };
}

/**
 * Calculate detention, layover, TONU, and lumper accessorials.
 */
function calculateDetentionLayover(input = {}) {
  const arrivalIso = input.arrival_iso;
  const departureIso = input.departure_iso;
  const freeHours = input.free_hours != null ? Number(input.free_hours) : 2;
  const hourlyRate = input.detention_rate_per_hour != null ? Number(input.detention_rate_per_hour) : 75;
  const maxDetentionUsd = input.max_detention_usd != null ? Number(input.max_detention_usd) : 500;
  const layoverRate = input.layover_rate_per_day != null ? Number(input.layover_rate_per_day) : 250;
  const tonuUsd = input.tonu_triggered ? Number(input.tonu_rate_usd != null ? input.tonu_rate_usd : 250) : 0;
  const lumperUsd = Number(input.lumper_receipt_usd || 0);
  const onTimeArrival = input.on_time_arrival !== false;
  const loadId = String(input.load_id || 'LOAD').trim();
  const stopType = String(input.stop_type || 'Delivery').trim();

  let totalWaitHours = Number(input.wait_hours || 0);
  if (arrivalIso && departureIso) {
    const a = Date.parse(arrivalIso);
    const d = Date.parse(departureIso);
    if (!Number.isNaN(a) && !Number.isNaN(d) && d >= a) {
      totalWaitHours = (d - a) / 3600000;
    }
  }
  totalWaitHours = round2(Math.max(0, totalWaitHours));

  let billableHours = 0;
  let detentionUsd = 0;
  let layoverDays = 0;
  let layoverUsd = 0;
  let eligibilityNote = 'On-time arrival confirmed; standard detention rules apply.';

  if (!onTimeArrival) {
    eligibilityNote = 'Carrier arrived late for appointment; detention waived per standard brokerage terms unless shipper-approved.';
  } else if (totalWaitHours > freeHours) {
    if (totalWaitHours >= 24) {
      layoverDays = Math.floor(totalWaitHours / 24);
      layoverUsd = round2(layoverDays * layoverRate);
      const remHours = Math.max(0, totalWaitHours - layoverDays * 24 - freeHours);
      billableHours = Math.ceil(remHours * 4) / 4; // 15-min increments
      detentionUsd = round2(Math.min(maxDetentionUsd, billableHours * hourlyRate));
    } else {
      billableHours = Math.ceil((totalWaitHours - freeHours) * 4) / 4;
      detentionUsd = round2(Math.min(maxDetentionUsd, billableHours * hourlyRate));
    }
  }

  const totalAccessorialUsd = round2(detentionUsd + layoverUsd + tonuUsd + lumperUsd);
  const shipperNotice = [
    `Subject: Accessorial Notice — ${loadId} (${stopType})`,
    `Wait Time: ${totalWaitHours}h (Free Time: ${freeHours}h | Billable Detention: ${billableHours}h @ $${hourlyRate}/h)`,
    `Breakdown: Detention $${detentionUsd.toFixed(2)} | Layover (${layoverDays}d) $${layoverUsd.toFixed(2)} | TONU $${tonuUsd.toFixed(2)} | Lumper $${lumperUsd.toFixed(2)}`,
    `Total Requested Accessorials: $${totalAccessorialUsd.toFixed(2)}`,
    `Note: ${eligibilityNote} Please confirm approval so we can issue the revised rate confirmation.`
  ].join('\n');

  return {
    version: VERSION,
    load_id: loadId,
    stop_type: stopType,
    on_time_arrival: onTimeArrival,
    total_wait_hours: totalWaitHours,
    free_hours: freeHours,
    billable_detention_hours: billableHours,
    detention_usd: detentionUsd,
    layover_days: layoverDays,
    layover_usd: layoverUsd,
    tonu_usd: round2(tonuUsd),
    lumper_usd: round2(lumperUsd),
    total_accessorial_usd: totalAccessorialUsd,
    eligibility_note: eligibilityNote,
    shipper_notice: shipperNotice
  };
}

/**
 * Triage carrier check-call & ELD GPS telemetry for spoofing / double-brokering / ETA risk.
 */
function triageCheckCallSpoofing(input = {}) {
  const alerts = [];
  const add = (severity, code, message) => alerts.push({ severity, code, message });

  const loadId = String(input.load_id || 'LOAD').trim();
  const prevLat = input.prev_lat != null ? Number(input.prev_lat) : null;
  const prevLon = input.prev_lon != null ? Number(input.prev_lon) : null;
  const currLat = input.curr_lat != null ? Number(input.curr_lat) : null;
  const currLon = input.curr_lon != null ? Number(input.curr_lon) : null;
  const hoursBetweenPings = Number(input.hours_between_pings || 0);
  const eldStaleHours = Number(input.eld_stale_hours || 0);
  const remainingMiles = Number(input.remaining_miles || 0);
  const hoursUntilAppt = Number(input.hours_until_appt || 0);
  const avgSpeedMph = Number(input.avg_speed_mph || 55);
  const driverPhoneMatchesDispatch = input.driver_phone_matches_dispatch !== false;
  const eldActive = input.eld_active !== false;

  let impliedDistanceMiles = null;
  let impliedSpeedMph = null;
  if (prevLat != null && prevLon != null && currLat != null && currLon != null) {
    impliedDistanceMiles = round2(haversineMiles(prevLat, prevLon, currLat, currLon));
    if (hoursBetweenPings > 0) {
      impliedSpeedMph = round2(impliedDistanceMiles / hoursBetweenPings);
      if (impliedSpeedMph > 85) {
        add('HIGH', 'IMPOSSIBLE_GPS_JUMP', `Implied speed ${impliedSpeedMph} mph (${impliedDistanceMiles} mi in ${hoursBetweenPings}h) exceeds 85 mph — high GPS spoofing / VPN / substituted tractor risk.`);
      } else if (impliedSpeedMph < 5 && hoursBetweenPings >= 6 && remainingMiles > 100) {
        add('MEDIUM', 'UNEXPLAINED_STALL', `Truck moved only ${impliedDistanceMiles} mi in ${hoursBetweenPings}h with ${remainingMiles} mi remaining.`);
      }
    }
  }

  if (!eldActive) {
    add('HIGH', 'ELD_DISCONNECTED', 'Carrier ELD/MacroPoint tracking is disconnected. Require live driver callback + timestamped BOL photo.');
  } else if (eldStaleHours >= 4) {
    add('HIGH', 'STALE_ELD_PING', `Last ELD GPS ping was ${eldStaleHours}h ago (>= 4h threshold).`);
  }

  if (!driverPhoneMatchesDispatch) {
    add('HIGH', 'DRIVER_PHONE_MISMATCH', 'Driver callback number does not match FMCSA/dispatch record — verify carrier identity to prevent double-brokering.');
  }

  let etaHoursNeeded = null;
  let etaStatus = 'UNKNOWN';
  let slipHours = 0;
  if (remainingMiles > 0 && hoursUntilAppt > 0) {
    etaHoursNeeded = round2(remainingMiles / Math.max(30, avgSpeedMph));
    // Add 10h HOS rest block if remaining drive > 11h
    const hosRestHours = etaHoursNeeded > 11 ? Math.floor(etaHoursNeeded / 11) * 10 : 0;
    const totalNeeded = round2(etaHoursNeeded + hosRestHours);
    slipHours = round2(totalNeeded - hoursUntilAppt);
    if (slipHours > 0.5) {
      etaStatus = 'LATE_RISK';
      add('HIGH', 'APPT_SLIP_RISK', `Estimated ${totalNeeded}h needed (incl. ${hosRestHours}h HOS rest) vs ${hoursUntilAppt}h until appointment (+${slipHours}h late).`);
    } else if (slipHours > -1.0) {
      etaStatus = 'TIGHT';
      add('MEDIUM', 'TIGHT_WINDOW', `Less than 1h buffer before appointment (${totalNeeded}h needed vs ${hoursUntilAppt}h left).`);
    } else {
      etaStatus = 'ON_TIME';
    }
  }

  const highCount = alerts.filter(a => a.severity === 'HIGH').length;
  const riskLevel = highCount >= 2 ? 'CRITICAL' : highCount === 1 ? 'HIGH' : alerts.length > 0 ? 'MEDIUM' : 'LOW';

  const shipperUpdate = [
    `Load ${loadId} Status Update:`,
    `- Tracking Status: ${etaStatus} | Remaining: ${remainingMiles} mi | Appointment Window: ${hoursUntilAppt}h`,
    `- Risk Level: ${riskLevel}${alerts.length ? ` (${alerts.map(a => a.code).join(', ')})` : ' (No anomalies detected)'}`,
    etaStatus === 'LATE_RISK'
      ? `- Action: Proactive reschedule requested (+${slipHours}h projected delay). Dispatch is actively monitoring driver.`
      : `- Action: Carrier verified and progressing toward appointment.`
  ].join('\n');

  return {
    version: VERSION,
    load_id: loadId,
    risk_level: riskLevel,
    eta_status: etaStatus,
    implied_distance_miles: impliedDistanceMiles,
    implied_speed_mph: impliedSpeedMph,
    eta_hours_needed: etaHoursNeeded,
    slip_hours: slipHours,
    alerts,
    shipper_update: shipperUpdate
  };
}

module.exports = {
  VERSION,
  haversineMiles,
  auditRateConfirmation,
  calculateDetentionLayover,
  triageCheckCallSpoofing
};
