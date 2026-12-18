# Aftertake · Music, permissions and data

Product guide for the local beta, updated 18 December 2026. This guide describes current features and limits. It does not constitute final legal terms for a public service. The operating company and contact details remain **TODO** at the founder’s request.

The release package includes [draft terms](legal/TERMS-DRAFT.md), a [privacy notice](legal/PRIVACY-DRAFT.md), a [copyright procedure](legal/COPYRIGHT-PROCEDURE.md), an [artist collaboration worksheet](legal/COLLABORATION-AGREEMENT.md) and a [legal checklist](legal/RELEASE-LEGAL-CHECKLIST.md). Each document still needs review. None has been published or approved by counsel.

## Choosing a license

Posting music does not transfer rights to Aftertake. Each artist must have the authority to grant all the rights they offer. A license label alone cannot prove that the uploader holds those rights.

| Choice | What others can do | Limits |
| --- | --- | --- |
| **Restricted collaboration** (default) | Store and play audio in Aftertake and create and post musical responses in the app on a non-exclusive basis. | Publishing elsewhere, distributing through music platforms or using the work commercially requires a separate written agreement with the relevant rights holders. |
| **CC BY 4.0** (explicit choice) | Copy, distribute and adapt the work, including commercially, with credit, a link to the license and an indication of changes. | The license offers no exclusivity, general waiver of all rights or assurance that the uploader has cleared third-party material. |

Preserve the attribution information supplied with CC BY material. Avoid suggesting that the creator endorses a use. Do not impose additional legal or technical restrictions that interfere with the freedoms granted under the license. Permissions for compliant uses remain irrevocable, including after deletion of the post. See the [official CC BY 4.0 summary](https://creativecommons.org/licenses/by/4.0/).

The license does not automatically cover all personality, privacy or moral rights. To the extent possible, the licensor waives collecting royalties for exercising licensed rights. Rights to remuneration that cannot be waived remain reserved. Avoid promising that royalties can never apply. The legal text governs attribution, termination for breach and other conditions. See [CC BY 4.0, Sections 2, 3 and 6](https://creativecommons.org/licenses/by/4.0/legalcode.en).

**Restricted ideas remain public.** The restriction governs permitted uses. Aftertake does not provide DRM or invite-only playback. A listener may capture public audio. Licensing leaves statutory exceptions and limitations intact.

## Recording and returning a contribution

1. **Record in Aftertake.** Choose an input exposed by the browser, including a supported computer audio interface. Input labels and device IDs stay on the device. Use headphones to keep the reference track out of the recording. Preview a take and save your own recording locally before posting.
2. **Work offline.** If the idea is restricted, obtain the creator’s approval first. Choose **Download WAV** and **Save permission receipt**. Import the original at 0:00 in your recording software. Keep the receipt with the session.
3. **Choose the right file.** Use **Upload a track** for an isolated part. Choose **Separate track** to preview it with the original and adjust timing. Use **Return a mix** to post one exported file that already includes the original and your additions. **Full mix** plays on its own and starts at zero.
4. **Review and post.** Enter the title, select your role, describe changes and confirm the rights. A posted contribution appears publicly on the original idea. The app does not automatically post a recording or send a private file through chat.
5. **Choose whether to share a restricted return.** The contributor can use **Allow owner to download** after posting. This gives the idea owner permission to take that one track or mix offline for the collaboration. **Revoke download access** stops future downloads. CC BY 4.0 releases remain open under their license.

The server applies the original idea’s license to each contribution. The contributor confirms that choice before posting. This is a condition of participation in Aftertake. CC BY itself does not impose ShareAlike. It permits adapter licenses that leave the original license requirements intact. See [CC BY 4.0, Section 3(a)(4)](https://creativecommons.org/licenses/by/4.0/legalcode.en).

## Credits and file records

The interface links each contribution to its original idea, artist and license. Posting a contribution does not automatically give its creator rights to the entire song.

An original idea’s JSON permission receipt includes the source, credit, license or permission scope and SHA-256 hash. For a restricted grant it also identifies the requester and time of approval. Keep this receipt with the original file. It covers the original only. Retain the names and roles of all contributors used in a mix and a description of the changes.

A returned WAV contains the file the contributor posted. Aftertake does not combine parts into an automatically exported session. A returned file has its own download permission records. The original idea’s receipt does not authorize downloading other artists’ contributions.

## Permissions in each direction

| File | Who controls downloads for restricted collaborations | Scope |
| --- | --- | --- |
| Original idea | The idea owner approves each requesting account. | `aftertake-offline-collaboration-2026-12-18-v2-en` permits a copy for offline recording or editing and a credited response in Aftertake. |
| Returned separate track or full mix | The contributor can grant the idea owner access after posting. The setting is off by default. | `aftertake-return-2026-12-18-v1` permits offline work on this collaboration. External distribution, release or commercial use requires separate authorization. |

To request a restricted original, sign in and explicitly accept the purpose. The idea owner can review requests on the idea page, message the requester, approve or decline access and revoke future access. Approval requires checking an initially empty confirmation box. The server keeps the accepted scope and version on the request along with technical events.

Approval of an original download does not imply an approval in the other direction. Posting a track also does not automatically grant the idea owner download permission. The contributor can download their own track. The server records grants, revocations and downloads of returns. Neither permission transfers ownership, sets shares or authorizes redistribution or commercial release.

The server checks download eligibility on each request. When both the idea and contribution are under CC BY 4.0, no account or additional approval is required for the offered download. Blocking another artist stops restricted access between the parties without canceling a CC license. Withdrawing permission stops future delivery through Aftertake. It cannot remove existing copies or undo previously authorized uses.

These controls apply to official downloads. Playback URLs for published content remain public and may be captured by listeners.

## Messages and release agreements

An artist can start a private conversation about an idea without download approval. The creator can respond from the requests list. The API checks participants. Artists can block others and report messages. The public discussion on an idea page is separate from **Messages**.

The server stores messages without end-to-end encryption. Messages do not automatically assign shares or commercial rights. For a release, make a separate clear agreement with all relevant rights holders. Download permission stays limited to the displayed scope.

Aftertake does not calculate composition shares, master shares or revenue. The app does not generate a contract between collaborators. A separate agreement can establish ownership of each contribution, release permissions, credits, percentages, expenses and distribution responsibilities. Aftertake presumes no 50/50 split and requires no later agreement to exercise rights already granted under CC BY.

## Distinct rights in one recording

The composition, lyrics, performance and recording can have different rights holders. Permission for one file may leave other elements uncleared. Writers, performers and recording producers can hold distinct rights. See [WIPO on intellectual property and music](https://www.wipo.int/en/web/music).

Uploaders confirm their rights to their own material and to any samples, beats, lyrics or voices belonging to others. A sample license may permit a release while prohibiting standalone redistribution or open relicensing of the sample. Check the actual agreement. Aftertake does not automatically verify provenance.

In the EU, an eligible work receives protection automatically without mandatory registration. Copyright covers creative expression. An abstract idea alone does not establish a claim. A posting date records a platform event. It does not certify ownership or replace an assessment of originality or rights holders. See the [European Commission’s copyright guide](https://intellectual-property-helpdesk.ec.europa.eu/ip-management-and-resources/copyright_en).

## Publication confirmations

The posting form asks both idea creators and contributors to confirm the following.

> I own or have all necessary rights to the recording, composition, lyrics, samples and performances. I agree to publish and collaborate under the selected license.

For a contribution, the form also names the original idea’s license. The open license option includes this explanation.

> Others can share and adapt your work, even commercially, with attribution. You cannot revoke these permissions while the license terms are met.

The confirmation box starts unchecked. The product keeps the license attached to the existing post. A later change cannot cancel earlier CC permissions. New accounts and posts record `aftertake-2026-12-18-collaboration-v3-en`. Older records keep their original version. Requests and approvals have their own versioned scope. Before launch, define and implement notifications and renewed acceptance for material changes without rewriting acceptance history.

## Accounts, data and reports

The local beta uses an artist name, email and password. A local database stores profiles, ideas, contributions, likes and bookmarks. The server stores audio files, salted scrypt password hashes and session token hashes. Account holders see their email in their own account response. Public profiles omit it. These measures do not constitute security certification.

General reports identify the reporting account, idea, reason and details. `POST /api/reports` confirms receipt with status `received`. The separate `POST /api/copyright-notices` form requires no account. Claimants identify the rights holder or representative, email, original work, reported material and reason, and affirm good faith and accuracy. An evidence link is optional. Claimant information stays private. A reference confirms receipt only.

Copyright reports and snapshots of reported content survive deletion of the idea or its creator’s account. Approve a retention period and automatic cleanup before launch.

Designated moderators can record reasons, restrict or restore the specific material, review private evidence and issue notifications. See the [moderator guide](MODERATION.md). These features do not deliver automatic legal judgments, provide an operational team or guarantee a response time. Email requires a configured transport. Account deletion cannot withdraw copies others obtained under a valid license.

Deleting an account or idea may remove dependent requests, permission records and chat. Save the original permission receipt. It does not constitute a qualified electronic signature, qualified timestamp or proof of ownership. Production needs a justified policy for retention and evidence preservation. A SHA-256 hash identifies file bytes. It cannot identify their creator.

## Before public release

- Identify the operator and publish working copyright and data protection contacts. Define target territories and an age policy.
- Tailor the terms and privacy notice to actual purposes, legal bases, recipients, providers, transfers, retention, individual rights and request handling.
- Implement review and appeal procedures, verification of reports, communication of decisions and handling of repeated infringements. Assess applicable obligations against the service’s jurisdiction and scale.
- Verify email at registration. Test SMTP and actual delivery of password reset emails. Prepare abuse controls, backup restoration and deletion from backups.
- Have counsel review restricted collaboration permissions and acceptance of terms. This guide and the in-app text do not certify readiness for public launch.
