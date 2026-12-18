# Aftertake · Draft privacy notice

**Draft for review, updated 18 December 2026. Data controller (TODO).** Before publishing, complete the provider list, contact details, legal bases and actual retention periods.

## Data used in the current app

| Data | Purpose | Access |
| --- | --- | --- |
| Email, salted password hash and sessions | Account and sign-in | Account holders can see their email. The API never returns passwords. |
| Expiring token hashes, request counts and password reset messages | Password resets and abuse prevention | Server and configured email provider as applicable. The link is intended for the account holder. |
| Artist name, roles, bio and optional location | Profile and collaboration | Profiles and credits may be public. |
| Audio input labels and device IDs exposed by the browser | Choose a microphone or interface for a recording | Local to the device. Aftertake does not upload these identifiers or labels. |
| Audio, title, description, license and acceptance time | Playback, recording and contributions | Public after posting. |
| Likes and bookmarks | Organizing ideas | Accounts see their own selections. Like counts are public. |
| Requests, decisions, scope, SHA-256 hash and download events | Applying permissions to originals and returned tracks and keeping technical records | Access depends on the endpoint and the user’s role as creator, requester or contributor. |
| Messages, participants, blocks and message reports | Conversations and abuse handling | Participants see messages. Reports stay private. |
| Claimant name, email, work, explanation and links | Copyright reports | Stored separately without public listings. |
| Private audio copy, file hash, decisions, roles and notification status | Investigating reports and documenting actions | Authorized moderators. Creators receive relevant decisions without the claimant’s contact details. |

### Audio inputs and recording

The browser may request microphone access when you ask Aftertake to find inputs or start recording. Available devices depend on browser permissions and the operating system. Choosing an interface sends neither the device name nor its ID to the Aftertake API.

A practice take over a demo stays in the browser until you save or close it. Opening the recorder, previewing a take or preparing a file does not publish it. Posting an idea, separate track or full mix sends the audio and relevant metadata to the API. Aftertake has no voice-based biometric identification feature.

## Decisions for a public service

For each purpose, the controller must document the applicable legal basis, recipients, transfers and safeguards, retention period or criteria and how people can exercise their rights. Accepting the terms does not provide blanket consent for all processing. Review rights and exceptions in context, including access, rectification, erasure, restriction, objection and portability. See [GDPR Articles 5–6, 12–22 and 32](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng).

| Controller decision | Status |
| --- | --- |
| Company, registered address, privacy contact and data protection officer if required | TODO |
| Contracts with hosting, storage, email and support providers | TODO. No representation that contracts are signed. |
| Storage countries, subprocessors and transfers | TODO after selecting infrastructure. |
| Retention for accounts, chat, permissions and disputes | TODO by category. |
| Backup retention and deletion | TODO. Test restoration and reapply deletions. |
| Data requests, requester verification and supervisory authority contact | TODO |
| Policy for minors and necessary checks | TODO |
| Incident register, response procedure and responsible person | TODO |

## Security measures and known limitations

The server uses scrypt for password hashing and stores hashes of session and password reset tokens. A password reset link expires after 30 minutes and works once. The app keeps the reset token out of `localStorage`. It stores the session token in `localStorage`, which is not a secure credential vault. Production requires HTTPS, protection against cross-site scripting, access controls, backups and monitoring. A local development certificate cannot replace a valid public certificate.

Messages lack end-to-end encryption. Someone with administrative access to the server or database may be able to read them. In production, restrict, justify and log such access. The current code has no advertising or audience analytics integration. Revisit the App Privacy and Data Safety disclosures after adding SDKs.

## Deletion in the beta and future retention policy

Deleting an account removes dependent local records, including conversations involving the account, password reset tokens and associated access records. The other participant may also lose the conversation. Deleting an idea removes its contributions. Permission records can change or disappear.

The server stores copyright reports, captured audio evidence, decisions and communications records separately. They do not yet expire automatically. This gap blocks launch and does not justify indefinite retention. Account deletion cannot automatically recall messages already delivered to the email provider or copies saved locally for testing.

**TODO before production** Document a justified approach to evidence needed in a dispute, access and retention limits, a request procedure and any exceptions. Avoid promising erasure of copies held by third parties. Existing Creative Commons licenses may continue.

## Public notice

Publish the final policy at a public URL that works without signing in. Link it in the app, at registration and in the stores. Publish a separate account deletion request page where a store requires one. This documentation does not host those public pages.
