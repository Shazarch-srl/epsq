# ADR-0031: On the desktop, the workstation names the person

- Status: Accepted
- Date: 2026-12-11

## Context

"Agents propose, people commit" (ADR-0007) needs the server to know which person makes a
write. A served stack learns it from an authenticating proxy (ADR-0011). The desktop
([ADR-0030](0030-run-editor-server-and-postgresql-on-the-workstation.md)) has no proxy: its
server answers only the shell that started it, and that shell is used by one person.

The ledger already records each operation's agent and the person who commits
(`epsq.change_set.committed_by`); history shows who proposed and who approved.

On a database managed by an institution, the database role is what the institution
authenticates and authorises. Several people may share one role, or each may have their own.

## Decision

- The shell starts the server with the name of the person using it. The server accepts that
  name only together with the launch secret of ADR-0030, and refuses to start with a name
  and no secret: without the secret, anyone reaching the port would act as that person.
- For a local project, the name defaults to the full name of the computer's account and can
  be changed in Settings.
- A connection to a database managed elsewhere needs a profile before it opens, even when its
  role may only read: the name EPSq records for that connection, kept with it. It can be
  reviewed in Settings. The database's grants decide what that person may do.
- The commit confirmation names the person who approves; cancelling leaves the draft open.
- ADR-0011 stays the rule for served stacks.

## Consequences

- On the desktop the recorded name is declared by the workstation's user, not verified by an
  identity provider. The database role is what authenticates. An institution that needs to
  know who approved each change gives each person their own database role, or serves EPSq
  behind its single sign-on as ADR-0011 describes.
- The same person on two workstations is one agent if both use the same name; a different
  spelling makes another agent, as a renamed person does under ADR-0011.
- Recording the database role beside the person's name, so the two can be compared later, is
  left to a later decision.
