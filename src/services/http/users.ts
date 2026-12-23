/**
 * User accounts over HTTP (docs/server/02-api.md §7.10). Answers are parsed
 * with the shared schemas; every write carries the form's key.
 */
import { CreatedUser, TemporaryPassword, User, UsersView, type Id } from "@/shared/schemas";
import type { UsersRepository } from "../contracts";
import type { Requester } from "./request";

export function httpUsers(request: Requester): UsersRepository {
  const write = (method: "POST" | "PUT", path: string, key: Id, body?: unknown) =>
    request<unknown>(path, {
      method,
      headers: { "Idempotency-Key": key },
      ...(body === undefined ? {} : { body }),
    });
  return {
    list: async () => UsersView.parse(await request("/v1/users")),
    create: async (input, key) => CreatedUser.parse(await write("POST", "/v1/users", key, input)),
    update: async (id, input, key) => User.parse(await write("PUT", `/v1/users/${id}`, key, input)),
    setActive: async (id, active, key) =>
      User.parse(await write("POST", `/v1/users/${id}/active`, key, { active })),
    resetPassword: async (id, key) =>
      TemporaryPassword.parse(await write("POST", `/v1/users/${id}/reset-password`, key)),
    unlock: async (id, key) => {
      await write("POST", `/v1/users/${id}/unlock`, key);
    },
  };
}
