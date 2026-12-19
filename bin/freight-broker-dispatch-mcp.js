#!/usr/bin/env node
'use strict';

const readline = require('node:readline');
const {
  VERSION,
  auditRateConfirmation,
  calculateDetentionLayover,
  triageCheckCallSpoofing
} = require('../src/core.js');

const ORDER_URL = 'https://4eok.185.8.106.224.sslip.io/h/N114?utm_source=mcp-registry&utm_medium=freight-broker-dispatch-mcp';
const WEB_TOOL_URL = 'https://qordjr2037-ctrl.github.io/freight-broker-dispatch-mcp/?src=mcp';

function ctaFooter() {
  return [
    '',
    'Automate 24/7 AI check-calls, ELD GPS spoofing detection, TMS webhooks & shipper updates:',
    `  LoadDesk (N114): ${ORDER_URL}`,
    `  Free web auditor & shareable report: ${WEB_TOOL_URL}`
  ].join('\n');
}

const TOOLS = [
  {
    name: 'audit_rate_confirmation',
    description: 'Audit a freight rate confirmation / load tender for MC/DOT validity, linehaul+fuel math, RPM margin vs customer rate, overweight/reefer gaps, missing accessorial clauses, and double-brokering red flags.',
    inputSchema: {
      type: 'object',
      properties: {
        load_id: { type: 'string', description: 'Broker load / shipment reference ID' },
        mc_number: { type: 'string', description: 'Carrier MC number (e.g. MC-123456)' },
        dot_number: { type: 'string', description: 'Carrier USDOT number' },
        carrier_email: { type: 'string', description: 'Carrier dispatch email address' },
        equipment: { type: 'string', description: 'Equipment type (Dry Van, Reefer, Flatbed)' },
        miles: { type: 'number', description: 'Loaded miles' },
        linehaul_usd: { type: 'number', description: 'Carrier linehaul amount in USD' },
        fuel_surcharge_usd: { type: 'number', description: 'Fuel surcharge in USD' },
        accessorials_usd: { type: 'number', description: 'Pre-approved accessorials in USD' },
        stated_total_usd: { type: 'number', description: 'Stated total on the rate confirmation PDF' },
        customer_rate_usd: { type: 'number', description: 'Shipper/customer billed rate in USD' },
        weight_lbs: { type: 'number', description: 'Commodity weight in lbs' },
        reefer_temp_f: { type: 'number', description: 'Required reefer temperature in °F (if Reefer)' },
        clauses_text: { type: 'string', description: 'Raw terms/clauses text from rate confirmation' }
      },
      required: ['miles', 'linehaul_usd']
    }
  },
  {
    name: 'calculate_detention_layover',
    description: 'Calculate carrier detention, layover, TONU, and lumper accessorial charges from arrival/departure timestamps or wait hours, and draft a shipper accessorial notice.',
    inputSchema: {
      type: 'object',
      properties: {
        load_id: { type: 'string', description: 'Load ID' },
        stop_type: { type: 'string', description: 'Pickup or Delivery' },
        arrival_iso: { type: 'string', description: 'Arrival timestamp in ISO-8601 format' },
        departure_iso: { type: 'string', description: 'Departure timestamp in ISO-8601 format' },
        wait_hours: { type: 'number', description: 'Total dwell hours (used if timestamps omitted)' },
        free_hours: { type: 'number', description: 'Free time hours (default 2)' },
        detention_rate_per_hour: { type: 'number', description: 'Detention hourly rate USD (default 75)' },
        max_detention_usd: { type: 'number', description: 'Detention cap USD (default 500)' },
        layover_rate_per_day: { type: 'number', description: 'Layover daily rate USD (default 250)' },
        tonu_triggered: { type: 'boolean', description: 'Whether Truck Order Not Used applies' },
        tonu_rate_usd: { type: 'number', description: 'TONU fee USD (default 250)' },
        lumper_receipt_usd: { type: 'number', description: 'Verified lumper receipt USD' },
        on_time_arrival: { type: 'boolean', description: 'Did carrier arrive on time? (default true)' }
      }
    }
  },
  {
    name: 'triage_check_call_spoofing',
    description: 'Triage carrier check-call and ELD GPS coordinates for impossible speed jumps (>85 mph spoofing), stale pings (>=4h), phone mismatch double-brokering flags, and HOS-adjusted appointment ETA slip.',
    inputSchema: {
      type: 'object',
      properties: {
        load_id: { type: 'string', description: 'Load ID' },
        prev_lat: { type: 'number', description: 'Previous GPS latitude' },
        prev_lon: { type: 'number', description: 'Previous GPS longitude' },
        curr_lat: { type: 'number', description: 'Current GPS latitude' },
        curr_lon: { type: 'number', description: 'Current GPS longitude' },
        hours_between_pings: { type: 'number', description: 'Hours elapsed between previous and current ping' },
        eld_stale_hours: { type: 'number', description: 'Hours since last live ELD ping' },
        eld_active: { type: 'boolean', description: 'Is ELD/MacroPoint feed connected? (default true)' },
        driver_phone_matches_dispatch: { type: 'boolean', description: 'Does driver callback number match dispatch/FMCSA? (default true)' },
        remaining_miles: { type: 'number', description: 'Remaining miles to next appointment' },
        hours_until_appt: { type: 'number', description: 'Hours remaining until scheduled appointment' },
        avg_speed_mph: { type: 'number', description: 'Assumed average truck speed mph (default 55)' }
      },
      required: ['remaining_miles', 'hours_until_appt']
    }
  }
];

function handleToolCall(name, args) {
  if (name === 'audit_rate_confirmation') {
    const res = auditRateConfirmation(args || {});
    const summary = [
      `Rate Confirmation Audit — ${res.load_id}`,
      `Verdict: ${res.verdict} (Risk Score: ${res.risk_score}/100)`,
      `Carrier Total: $${res.computed_total_usd.toFixed(2)} ($${res.carrier_rpm.toFixed(2)}/mi)` +
        (res.gross_margin_usd != null ? ` | Margin: $${res.gross_margin_usd.toFixed(2)} (${res.gross_margin_pct}%)` : ''),
      `Findings: ${res.counts.high} HIGH, ${res.counts.medium} MEDIUM, ${res.counts.low} LOW`,
      ...res.findings.map(f => `  [${f.severity}] ${f.code}: ${f.message}`)
    ].join('\n') + ctaFooter();
    return { content: [{ type: 'text', text: summary }], structuredContent: res };
  }
  if (name === 'calculate_detention_layover') {
    const res = calculateDetentionLayover(args || {});
    return {
      content: [{ type: 'text', text: res.shipper_notice + ctaFooter() }],
      structuredContent: res
    };
  }
  if (name === 'triage_check_call_spoofing') {
    const res = triageCheckCallSpoofing(args || {});
    const summary = [
      res.shipper_update,
      res.implied_speed_mph != null ? `GPS Telemetry: ${res.implied_distance_miles} mi -> ${res.implied_speed_mph} mph` : '',
      ...res.alerts.map(a => `  [${a.severity}] ${a.code}: ${a.message}`)
    ].filter(Boolean).join('\n') + ctaFooter();
    return { content: [{ type: 'text', text: summary }], structuredContent: res };
  }
  return { isError: true, content: [{ type: 'text', text: `Unknown tool: ${name}` }] };
}

if (process.argv.includes('--self-test')) {
  const r1 = auditRateConfirmation({
    load_id: 'LD-9041',
    mc_number: 'MC-849201',
    dot_number: '3910284',
    carrier_email: 'dispatch99@gmail.com',
    equipment: 'Reefer',
    miles: 620,
    linehaul_usd: 1850,
    fuel_surcharge_usd: 150,
    stated_total_usd: 2100,
    customer_rate_usd: 2200,
    weight_lbs: 43000,
    clauses_text: 'Standard tender.'
  });
  const r2 = calculateDetentionLayover({
    load_id: 'LD-9041',
    stop_type: 'Delivery',
    arrival_iso: '2026-12-19T08:00:00Z',
    departure_iso: '2026-12-19T13:30:00Z',
    free_hours: 2,
    detention_rate_per_hour: 75,
    lumper_receipt_usd: 145
  });
  const r3 = triageCheckCallSpoofing({
    load_id: 'LD-9041',
    prev_lat: 41.8781,
    prev_lon: -87.6298,
    curr_lat: 39.7392,
    curr_lon: -104.9903,
    hours_between_pings: 3,
    eld_stale_hours: 5,
    driver_phone_matches_dispatch: false,
    remaining_miles: 450,
    hours_until_appt: 6
  });
  if (r1.verdict !== 'HOLD_BEFORE_TENDER') process.exit(1);
  if (r2.detention_usd !== 262.5 || r2.total_accessorial_usd !== 407.5) process.exit(2);
  if (r3.risk_level !== 'CRITICAL' || r3.eta_status !== 'LATE_RISK') process.exit(3);
  console.log(JSON.stringify({ ok: true, r1_verdict: r1.verdict, r2_total: r2.total_accessorial_usd, r3_risk: r3.risk_level }));
  process.exit(0);
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', line => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }
  const { id, method, params } = req;
  if (method === 'initialize') {
    send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: (params && params.protocolVersion) || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'freight-broker-dispatch-mcp', version: VERSION }
      }
    });
  } else if (method === 'notifications/initialized') {
    // no-op
  } else if (method === 'tools/list') {
    send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
  } else if (method === 'tools/call') {
    const out = handleToolCall(params && params.name, params && params.arguments);
    send({ jsonrpc: '2.0', id, result: out });
  } else if (id != null) {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
});
