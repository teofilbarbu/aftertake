import type { Artist, License } from './types';

export type CaseStatus = 'received' | 'reviewing' | 'information_requested' | 'restricted' | 'no_action' | 'restored';
export type DecisionAction = 'review' | 'request_information' | 'no_action' | 'restrict' | 'restore';
export interface CaseSummary {
  id: string; status: CaseStatus; version: number; createdAt: string; updatedAt: string;
  targetType: 'idea' | 'contribution'; targetId: string; title: string;
  claimantName: string; restrictionActive: boolean; targetAvailable: boolean;
}
export interface CopyrightCase extends CaseSummary {
  claim: { claimantName: string; contactEmail: string; relationship: string; originalWork: string; evidenceUrl: string; details: string; goodFaith: boolean; accuracyConfirmed: boolean; noticeVersion: string };
  targetSnapshot: Record<string, unknown>;
  currentTarget: { id: string; ideaId: string; title: string; description: string; author: Artist | null; license: License; restricted: boolean } | null;
  history: { id: string; action: DecisionAction | 'received'; reason: string; actor: { id: string; displayName: string } | null; createdAt: string; version: number; status: CaseStatus; restrictionActive: boolean }[];
  evidence: { available: boolean; sha256: string | null; bytes: number; audioUrl: string | null };
  notifications: { id: string; recipientType: 'author' | 'claimant'; channel: 'email'; status: 'queued' | 'disabled' | 'sent' | 'failed' | 'local'; createdAt: string; sentAt: string | null }[];
  reviewContact: string | null;
}
export interface ModerationNotification { id: string; noticeId: string; title: string; action: DecisionAction; reason: string; createdAt: string; readAt: string | null; reviewContact: string | null }
export const caseStatusLabel: Record<CaseStatus, string> = { received: 'Received', reviewing: 'Under review', information_requested: 'Information requested', restricted: 'Restricted', no_action: 'No action', restored: 'Restored' };
export const decisionLabel: Record<DecisionAction, string> = { review: 'Start review', request_information: 'Request information', no_action: 'Close without action', restrict: 'Restrict content', restore: 'Lift this restriction' };
export const actionPastLabel: Record<DecisionAction | 'received', string> = { received: 'Report received', review: 'Review started', request_information: 'Additional information requested', no_action: 'Closed without action', restrict: 'Restriction applied', restore: 'Restriction lifted' };
export function moderationDate(value: string) { return new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }); }
