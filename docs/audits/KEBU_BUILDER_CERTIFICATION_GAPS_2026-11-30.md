# Builder certification inventory
Candidate 4e40a9e2963f831bd7bcdd1385be2a241f46317f. Native-enabled full run: 7,701 passed; 97 pending. Five files failed during setup, with their 53 cases pending and included in the 97. Hosted checkout is handled separately.

| Pending cases | Prerequisite |
| --- | --- |
| 53 | Five KCD database files require the designated QA admin database connection; they correctly rejected the loopback database. Run separately from disposable native tests. |
| 25 | Builder Auth/RPC/isolation/section policies require the signed QA harness configuration and appropriate existing environment credentials. |
| 10 | Marketplace template source REST suite requires its local REST stack. |
| 7 | Generation browser suite requires the companion real Next.js server and Chromium. The dedicated local generation runner was started. |
| 2 | Real provider checks require the approved provider setup; local fixtures do not qualify. |

The 37 formerly skipped checkout tests passed separately. Do not use QA admin credentials for disposable fixtures, disable QA guards, or treat this inventory as certification.
