'use client';
import { ActionButton } from './action';
import { meetingOutcomeAction } from '@/actions/crm';
import { setConsultationAction } from '@/actions/work';

/** Before the call: confirm it. After it started: who came. */
export function MeetingControls({ id, confirmed, attended, started }: { id: string; confirmed: boolean; attended: boolean | null; started: boolean }) {
  return (
    <>
      {!started && !confirmed && <ActionButton run={() => meetingOutcomeAction(id, { confirmed: true })}>Confirm</ActionButton>}
      {started && attended === null && <ActionButton run={() => meetingOutcomeAction(id, { attended: true })}>They came</ActionButton>}
      {started && attended === null && <ActionButton className="btn-danger btn-sm" run={() => meetingOutcomeAction(id, { attended: false })}>No-show</ActionButton>}
    </>
  );
}
/** A call somebody books to pay for your time belongs in Consultations. */
export const IsConsultation = ({ id }: { id: string }) => <ActionButton className="text-left underline-offset-2 hover:text-white hover:underline disabled:opacity-50" title="Count this meeting as a consultation" run={() => setConsultationAction(id, true)}>Make it a consultation</ActionButton>;
