'use client';
import { ActionButton } from './action';
import { meetingOutcomeAction } from '@/actions/crm';

export function MeetingControls({ id, confirmed, attended }: { id: string; confirmed: boolean; attended: boolean | null }) {
  return (
    <div className="flex flex-wrap gap-2">
      {!confirmed && <ActionButton run={() => meetingOutcomeAction(id, { confirmed: true })}>Confirm</ActionButton>}
      {attended === null && <ActionButton run={() => meetingOutcomeAction(id, { attended: true })}>Attended</ActionButton>}
      {attended === null && <ActionButton className="btn-danger btn-sm" run={() => meetingOutcomeAction(id, { attended: false })}>No-show</ActionButton>}
    </div>
  );
}
