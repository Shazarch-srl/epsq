/** The computer account's full name: the default name for a local project's approvals (ADR-0031). */
import { execFile } from "node:child_process";
import { userInfo } from "node:os";

/** The account's full name where the system says it (macOS), else its user name. */
export function accountName(): Promise<string> {
  const login = userInfo().username;
  if (process.platform !== "darwin") return Promise.resolve(login);
  return new Promise((resolve) => {
    // `id -F` prints the full name macOS shows on the login screen.
    execFile("id", ["-F"], (error, stdout) =>
      resolve(error === null ? stdout.trim() || login : login),
    );
  });
}
