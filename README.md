# Freight Broker & Dispatch Operations MCP (`freight-broker-dispatch-mcp`)

> **Free 5-Second Online Freight Broker Rate Con, Detention/TONU & ELD Auditor (No Signup):** [Try Free in Browser ->](https://qordjr2037-ctrl.github.io/freight-broker-dispatch-mcp/?utm_source=gh-readme) | Automated 24/7 dispatch check-calls & ELD spoofing protection: [Start Free Trial ->](https://4eok.185.8.106.224.sslip.io/h/N114?utm_source=gh-readme)

[![Glama MCP Server](https://glama.ai/mcp/servers/@qordjr2037-ctrl/freight-broker-dispatch-mcp/badges/score.svg)](https://glama.ai/mcp/servers/@qordjr2037-ctrl/freight-broker-dispatch-mcp)


Zero-dependency **Model Context Protocol (MCP)** server and free browser toolkit for **freight brokers, 3PL dispatchers, and carrier operations teams**.

- **Live Web Auditor (No Signup):** [https://qordjr2037-ctrl.github.io/freight-broker-dispatch-mcp/](https://qordjr2037-ctrl.github.io/freight-broker-dispatch-mcp/)
- **24/7 AI Check-Calls, ELD Spoofing Protection & TMS Automation (LoadDesk):** [https://4eok.185.8.106.224.sslip.io/h/N114?utm_source=github](https://4eok.185.8.106.224.sslip.io/h/N114?utm_source=github)

## Tools Included

1. **`audit_rate_confirmation`** — Audits freight rate confirmations / load tenders for MC/DOT format, linehaul + fuel math mismatches, carrier RPM benchmarks, brokerage gross margin %, overweight (>45,000 lbs) and reefer temperature omissions, missing detention/TONU/POD/anti-double-brokering clauses, and free-email double-brokering red flags.
2. **`calculate_detention_layover`** — Computes detention (15-min increments after free time, with cap), multi-day layover, TONU, and lumper totals from ISO timestamps or wait hours, and generates a ready-to-send shipper accessorial approval notice.
3. **`triage_check_call_spoofing`** — Evaluates carrier check-call and ELD GPS coordinates for physically impossible speed jumps (>85 mph spoofing / VPN / substituted tractor), stale ELD pings (>=4h), dispatch phone mismatch, and HOS-adjusted appointment ETA slip, plus drafts a shipper status update.

## Quick Start (Claude Desktop / Cursor / MCP Clients)

Download the `.mcpb` bundle from [GitHub Releases](https://github.com/qordjr2037-ctrl/freight-broker-dispatch-mcp/releases) or run directly via Node.js (>=18):

```json
{
  "mcpServers": {
    "freight-broker-dispatch": {
      "command": "node",
      "args": ["/path/to/freight-broker-dispatch-mcp/bin/freight-broker-dispatch-mcp.js"]
    }
  }
}
```

## Verify Locally

```bash
node bin/freight-broker-dispatch-mcp.js --self-test
```

## License

MIT
