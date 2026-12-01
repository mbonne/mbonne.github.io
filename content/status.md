---
title: "Vendor Status"
description: "Live status of the SaaS vendors I depend on: Cloudflare, GitHub, Jamf and Google Workspace. Updated every 5 minutes from their public status feeds."
---

Current status of the services this site and my day-to-day work depend on. A Cloudflare Worker polls each vendor's public status feed every 5 minutes and publishes the result; this page just reads it.

{{< vendor-status src="https://status.buildtestrun.com/status.json" >}}
