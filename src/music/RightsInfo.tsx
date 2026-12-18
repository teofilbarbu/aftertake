import { useState } from 'react';
import { Copyright, Download, Globe2, LockKeyhole, MessageCircle, Music2, ShieldCheck } from 'lucide-react';
import CopyrightNoticeForm from './CopyrightNoticeForm';

export default function RightsInfo({ allowReport = true }: { allowReport?: boolean } = {}) {
  const [notice, setNotice] = useState(false);
  return (
    <div className="rights-info">
      <p className="rights-intro">You decide how others can build on your idea. Posting on Aftertake does not transfer ownership of your music to Aftertake or to other artists.</p>
      <p className="fine-print">Local beta rules · aftertake-2026-12-18-collaboration-v3-en. Operating company and contact details (TODO). Public release documents are in progress.</p>

      <div className="rights-grid">
        <section className="rights-option">
          <LockKeyhole size={23} aria-hidden="true" />
          <span className="rights-label">Default</span>
          <h3>Restricted collaboration</h3>
          <p>You allow Aftertake to host and play your work and other artists to respond with music in the app. Publishing elsewhere or releasing commercially requires a separate written agreement with the rights holders.</p>
          <p className="rights-note">Anyone can see and listen to your idea. The restriction applies to how others may use it.</p>
        </section>
        <section className="rights-option">
          <Globe2 size={23} aria-hidden="true" />
          <span className="rights-label">Open license</span>
          <h3>CC BY 4.0</h3>
          <p>You allow others to copy, share and adapt your work, even commercially. They must credit you, keep attribution details, include the license and indicate changes.</p>
          <p className="rights-note">Permissions already granted stay in effect while the license terms are met, even if you delete the post.</p>
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">Read the CC BY 4.0 license ↗</a>
        </section>
      </div>

      <section className="rights-section">
        <h3><Download size={19} aria-hidden="true" /> Download permissions</h3>
        <p>For a restricted idea, request permission from the creator. They decide for each account. Approval lets you download the audio, work on your contribution offline and post it back on Aftertake. It does not let you redistribute the file, release it commercially or claim someone else’s work.</p>
        <p>The creator can stop future downloads. This cannot recall downloaded copies or undo previously authorized uses. Save your permission receipt and discuss any release separately.</p>
        <p>For a restricted contribution, the contributor can separately allow the idea owner to download the returned track or mix and work on this collaboration offline. The contributor can turn off future downloads. Posting or approving an idea download does not grant this permission automatically.</p>
        <p>Under CC BY 4.0, you don’t need separate download approval. Public audio can be captured even when the download button is unavailable.</p>
      </section>

      <section className="rights-section">
        <h3><MessageCircle size={19} aria-hidden="true" /> Artist messages</h3>
        <p>You can contact the creator even without download permission. Only participants see the conversation in the app. The server stores messages without end-to-end encryption, so the operator may have technical access.</p>
        <p>You can block someone and report messages. Harassment, threats, spam, impersonation and sharing someone else’s personal information without permission are prohibited. A chat does not automatically create a contract, a share of copyright or a commercial license.</p>
      </section>

      <section className="rights-section">
        <h3><Music2 size={19} aria-hidden="true" /> Posting a contribution</h3>
        <p>Aftertake publishes contributions under the same terms as the original idea. This is an Aftertake rule. CC BY itself does not require the same license. You keep your rights to your own contribution. Attribution does not automatically assign copyright or revenue shares.</p>
      </section>

      <section className="rights-section">
        <h3><Copyright size={19} aria-hidden="true" /> Only upload music you can license</h3>
        <p>Check the rights to the composition, lyrics, recording, samples, performances and voices. Making your own recording doesn’t automatically give you the right to license the underlying song.</p>
        <p>Aftertake does not certify copyright or distribute royalties. The posting date records a platform event. It does not legally register your work.</p>
      </section>

      <section className="rights-section">
        <h3><ShieldCheck size={19} aria-hidden="true" /> Data and reports in the local beta</h3>
        <p>Your profile and published material are visible in the app. Your email stays private and your password is stored as a hash. The local server stores sessions and reports.</p>
        <p>Audio input names and device IDs stay on your device. You can listen to a take or save it locally before posting. The app sends audio to the server only when you post it.</p>
        <p>You can file a copyright report without an account here or from an idea page. False reports and unauthorized uploads are prohibited. Receiving a report does not establish infringement.</p>
        <p>Designated moderators use a private dashboard to review reports and audio evidence and record their reasons for each action. They can request more information, close a case without action, restrict content or lift a restriction. These decisions do not determine legal ownership. The creator cannot see the claimant’s private contact details.</p>
        <p>Creators can read moderation notifications in their accounts. Email delivery depends on the server settings. Test mode saves messages locally without sending them. Before launch we need to identify the operating company, responsible staff, review contact and operating procedure. The local beta offers no guaranteed response time. These terms do not remove the platform’s legal obligations or guarantee that others won’t copy audio.</p>
        <p>Password resets use a temporary, single-use link. Changing your password ends all active sessions. The reset page shows whether email delivery is configured, in local test mode or unavailable.</p>
        <p>Deleting your account removes associated data through the app’s deletion process, including conversations and related permissions. These records are not a permanent legal registry. Copyright reports are kept separately for review. The retention policy for launch is still TODO.</p>
        {allowReport && <button type="button" className="button secondary" aria-expanded={notice} onClick={() => setNotice(!notice)}><Copyright size={17}/>{notice ? 'Close form' : 'File a copyright notice'}</button>}
        {allowReport && notice && <CopyrightNoticeForm onCancel={() => setNotice(false)}/>}
      </section>
    </div>
  );
}
