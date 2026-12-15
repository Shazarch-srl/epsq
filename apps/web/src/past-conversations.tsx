/**
 * The Assistant's past conversations (`conversation-history.ts`): the list it shows in place of
 * the conversation, each to reopen or forget, and the latest few offered before a first
 * question, so a conversation closed by mistake is one click away.
 */
import { type PastConversation, titleOf } from "./conversation-history.ts";
import { IconButton } from "./inspector-parts.tsx";

/** Past conversations offered before a first question. */
const RECENT = 3;

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** How many questions a conversation had, and when it was put away. */
const detailOf = (conversation: PastConversation) => {
  const count = conversation.exchanges.length;
  return `${count} ${count === 1 ? "question" : "questions"} · ${when.format(new Date(conversation.ended))}`;
};

/** Every past conversation, the latest first, each to reopen or forget. */
export function PastConversations(props: {
  readonly past: readonly PastConversation[];
  readonly onReopen: (id: string) => void;
  readonly onForget: (id: string) => void;
}) {
  return (
    <section className="assistant-past" aria-labelledby="assistant-past-title">
      <h3 id="assistant-past-title">Past conversations</h3>
      {props.past.length === 0 ? (
        <p className="muted">No past conversations. Starting a new one puts the last one here.</p>
      ) : (
        <ul>
          {props.past.map((conversation) => (
            <li key={conversation.id} className="assistant-past-row">
              <button
                type="button"
                className="past-entry assistant-past-open"
                onClick={() => props.onReopen(conversation.id)}
              >
                <span className="assistant-past-title">{titleOf(conversation)}</span>
                <span className="muted">{detailOf(conversation)}</span>
              </button>
              <IconButton
                icon="remove"
                label={`Forget “${titleOf(conversation)}”`}
                onClick={() => props.onForget(conversation.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The latest past conversations, to take one up again before asking anything new. */
export function RecentConversations(props: {
  readonly past: readonly PastConversation[];
  readonly onReopen: (id: string) => void;
}) {
  if (props.past.length === 0) return null;
  return (
    <>
      <h4 className="assistant-recent-title" id="assistant-recent-title">
        Recent conversations
      </h4>
      <ul className="assistant-examples assistant-recent" aria-labelledby="assistant-recent-title">
        {props.past.slice(0, RECENT).map((conversation) => (
          <li key={conversation.id}>
            <button
              type="button"
              className="past-entry"
              onClick={() => props.onReopen(conversation.id)}
            >
              <span className="assistant-past-title">{titleOf(conversation)}</span>
              <span className="muted">{detailOf(conversation)}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
