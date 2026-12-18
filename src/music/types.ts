export interface Artist { id: string; displayName: string; handle: string; avatarColor: string }
export interface User extends Artist { email: string; bio: string; roles: string[]; location: string; createdAt: string; savedIds: string[]; likedIds: string[]; isModerator: boolean }
export type License = 'restricted' | 'cc-by-4.0';
export interface Idea { id: string; title: string; description: string; genre: string; bpm: number | null; key: string; mood: string; neededRoles: string[]; status: 'open' | 'in-progress' | 'closed'; author: Artist; audioUrl: string; duration: number; waveform: number[]; license: License; createdAt: string; isDemo: boolean; contributionCount: number; commentCount: number; likeCount: number }
export interface Contribution { id: string; ideaId: string; title: string; note: string; role: string; author: Artist; audioUrl: string; duration: number; waveform: number[]; mode: 'layer' | 'full'; allowOwnerDownload: boolean; offsetMs: number; createdAt: string; license: License }
export interface Comment { id: string; text: string; author: Artist; createdAt: string }
export interface IdeaDetail { idea: Idea; contributions: Contribution[]; comments: Comment[] }
export interface DownloadRequest { id: string; ideaId: string; requester: Artist; status: 'pending' | 'approved' | 'declined' | 'revoked'; note: string; createdAt: string; updatedAt: string; decidedAt: string | null; scopeVersion: string; scopeText: string }
export interface DownloadAccess { canDownload: boolean; isOwner: boolean; request: DownloadRequest | null; requests: DownloadRequest[]; scopeVersion: string; scopeText: string; license: License; requiresAuth: boolean; isDemo: boolean }
export interface DownloadReceipt { ideaId: string; title: string; author: Artist; license: License; sourcePath: string; sha256: string; filename: string; scopeVersion: string; scopeText: string; grant: { id: string; approvedAt: string; requester: Artist } | null; issuedAt: string; notice: string }
export interface Conversation { id: string; ideaId: string; ideaTitle: string; otherArtist: Artist; lastMessage: string; lastMessageAt: string; createdAt: string; blockedByMe: boolean; blockedByOther: boolean }
export interface PrivateMessage { id: string; conversationId: string; author: Artist; text: string; createdAt: string }
export const GENRES = ['Neo-soul', 'Electronic', 'Indie', 'R&B', 'Ambient', 'Alternative', 'Hip-hop', 'Pop', 'Rock', 'Jazz', 'Folk', 'Other'];
export const ROLES = ['Vocals', 'Production', 'Guitar', 'Keys', 'Bass', 'Drums', 'Lyrics', 'Mixing & mastering'];
export const licenseName = (license: License) => license === 'cc-by-4.0' ? 'CC BY 4.0' : 'Restricted collaboration';

// Translate only the former built-in choices. Keep custom tags and user text intact.
const legacyRoles = new Map([
  ['Voce', 'Vocals'], ['Producție', 'Production'], ['Chitară', 'Guitar'], ['Clape', 'Keys'],
  ['Bas', 'Bass'], ['Tobe', 'Drums'], ['Versuri', 'Lyrics'], ['Mix & master', 'Mixing & mastering'],
]);
export const roleName = (role: string) => legacyRoles.get(role) ?? role;
export const genreName = (genre: string) => genre === 'Altele' ? 'Other' : genre;
