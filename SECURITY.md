# Security Policy

**Finch Developer Software** takes the security of **Finch Code** and our users seriously. We appreciate the security research community's efforts in responsibly disclosing vulnerabilities to help keep our software safe.

## Supported Versions

Because Finch Code is free and actively maintained, security patches are applied exclusively to the latest release across all supported platforms (`macOS`, `Windows`, and `Linux` for both `x64` and `arm64`).

| Version | Supported |
| :--- | :--- |
| **Latest Release (1.x)** | :white_check_mark: Supported |
| **Older Releases (< 1.x)** | :x: Unsupported |

Please ensure you are running the latest version of Finch Code before submitting a report.

---

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, discussions, or community chat channels.**

Instead, please report them privately using one of the following methods:

1. **GitHub Private Vulnerability Reporting:** Use the **"Report a vulnerability"** button under the **Security** tab of this repository (recommended).
2. **Direct Email:** Send a detailed report to **greenhenry441@gmail.com**.

### What to Include in Your Report
To help us triage and resolve the issue quickly, please include as much of the following information as possible:

* **Vulnerability Type:** (e.g., Remote Code Execution, Arbitrary File Read, Extension Sandbox Escape, AI Prompt Injection, Privilege Escalation).
* **Affected Environment:** Operating system, CPU architecture (`x64` or `arm64`), and exact Finch Code version number.
* **Steps to Reproduce:** Clear, step-by-step instructions or a minimal proof-of-concept (PoC) script/project.
* **Impact Assessment:** A brief explanation of how an attacker could exploit the issue.

---

## Disclosure Process & Timeline

* **Acknowledgment:** We will acknowledge receipt of your vulnerability report within **48 hours**.
* **Investigation & Fix:** Our engineering team will investigate, verify the issue, and develop a patch. We will keep you updated on our progress.
* **Coordinated Disclosure:** Once a fix is released, we will publish a security advisory crediting your discovery (unless you prefer to remain anonymous). We ask that you refrain from publicly disclosing the vulnerability until a patch is available to users.

---

## Out of Scope

The following are generally considered out of scope for Finch Code security reports:

* Vulnerabilities in third-party extensions or user-configured external AI providers/APIs.
* Denial of Service (DoS) issues caused by intentionally malformed local files requiring user interaction to open.
* Social engineering, phishing, or physical attacks against Finch Developer Software staff or users.
* Reports from automated scanners without a verified proof of concept.

---

Copyright (c) 2026 **Finch Developer Software**. All rights reserved.
