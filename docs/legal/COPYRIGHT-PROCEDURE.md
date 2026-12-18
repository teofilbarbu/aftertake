# Aftertake · Copyright reports, decisions and appeals

**Proposed procedure for implementation before launch.** Updated 18 December 2026. Operating company and responsible staff remain **TODO**.

## Review principles

A clause assigning responsibility to users cannot by itself shield the operator. The applicable rules depend on what the service does. The Digital Services Act (DSA) sets conditions for hosting services and notice mechanisms. Ask counsel to assess the applicable provisions, exceptions and obligations. See [DSA Articles 6, 16–17 and, where applicable, 20–23](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32022R2065).

For a service that organizes user-uploaded music and makes it publicly available, also review Article 17 of Directive 2019/790 and the relevant national legislation. Avoid assuming that a takedown procedure addresses every obligation or that a small business exemption removes all requirements. See the [European Commission guidance on Article 17](https://eur-lex.europa.eu/legal-content/EN/TXT/?qid=1625142238402&uri=CELEX%3A52021DC0288).

## Available in the local beta

- Anyone can submit a copyright notice from an idea or **Rights & rules** without signing in.
- The form records the idea and optional contribution, rights holder or representative, contact information, original work, explanation, optional evidence link and explicit declarations.
- The server validates submissions, limits request frequency, stores reports privately and returns a reference with status `received`.
- Users can also submit general reports, report messages and block another artist.
- Moderators with a server-assigned role can filter copyright cases, access private evidence and record decisions with reasons.
- Moderators can restrict or restore the reported idea or contribution, including playback and downloads. Each case maintains its own restriction.
- Creators receive an in-app notification. The server records decision emails for the claimant and creator. Delivery requires a configured mail service. SMTP acceptance alone cannot establish inbox delivery or readership.

**Before launch**, staff the review team, publish monitored contacts, verify real notification delivery and receipt acknowledgments, establish an appeal channel, designate a reviewer and approve retention periods. The system does not automatically identify music or issue legal rulings. The copyright dashboard currently excludes general and message reports. See the [moderator guide](../MODERATION.md).

## Proposed review process

| Stage | Owner | Action and records |
| --- | --- | --- |
| Receipt | Copyright support (TODO) | Record the reference, exact material, date and contact. Acknowledge receipt without promising an outcome. |
| Triage | Trained moderator (TODO) | Check the explanation, URL or ID and evidence of representation. Request only essential missing information. |
| Preserve evidence | Authorized operator (TODO) | Keep necessary data, version, hash and context. Restrict access and document the legal basis and retention period. |
| Assess | Moderator and counsel as needed | Compare the work, rights claimed, licenses, agreements and relevant exceptions. Upload order alone cannot settle ownership. |
| Act | Moderator (TODO) | Restrict the specific material, leave it online or seek clarification. Record the reason, duration and scope. |
| Communicate | Support (TODO) | Explain the decision and applicable remedies to the claimant and creator. Avoid automatically forwarding private emails or evidence. |
| Appeal | Different reviewer (TODO) | Receive explanations and documents. Reassess without presuming the creator is at fault. |
| Close | Operator (TODO) | Record the outcome, next retention review and any response to repeated conduct. |

**Once staffed**, aim to triage within one business day and complete an initial assessment within 72 hours. These proposed internal targets do not establish legal deadlines, a service guarantee or a minimum waiting period. Urgent cases and duties to act promptly may require faster action.

### Questions for the moderator

- Does the claim concern the composition, master, performance, lyrics or a sample?
- Is the claimant the rights holder or an authorized representative? What evidence supports their claim?
- Does CC BY, a limited download grant, a separate agreement or a relevant legal exception apply? For offline work, check the permissions for the original and returned track separately.
- Does the claim concern missing credit, use beyond the agreed scope, false attribution or unauthorized copying?
- Can the moderator restrict only the disputed contribution and leave unrelated material available?

Never request identity documents in public. Avoid automatic server access to evidence links and unsafe attachment downloads. Keep claimant information private and distinguish allegations from verified findings.

## Repeated violations and abusive reports

Under the proposed policy, review confirmed cases in context. A warning, proportionate restriction or suspension should include reasons and the applicable appeal route. A report alone does not establish infringement, so avoid automatic deletion after a fixed number of reports. Respect legitimate rights enforcement and uses covered by a license or exception.

## If the service targets the US

Ask counsel to review DMCA Section 512 and the conditions for any applicable protections, including a designated agent, public contact, notices and counter-notices. The current form makes no claim to meet every DMCA formality. Review the procedure separately for each territory. See [U.S. Copyright Office guidance on Section 512](https://www.copyright.gov/512/index.html).

## Draft communications

> We received report [reference] concerning [material]. Receipt does not establish infringement. [Additional information needed, if any.] We will send the decision and applicable appeal options through [monitored channel].

> After reviewing [specific material], we decided to [action] because [facts and reason]. The action applies to [scope] for [duration]. You can appeal through [channel] within [applicable period].

These templates have not been sent. Use them in production only after the assigned team and channel are operational.
