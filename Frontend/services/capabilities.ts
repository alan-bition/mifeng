import { state } from "./session";
export type ServerCapabilities = {
  recordDateRange: boolean;
  reminderDelete: boolean;
  recordSubmissionLookup: boolean;
  monthlyStats: boolean;
  stoolStats: boolean;
};
let snapshot:
  | { token: string; families: number; capabilities: ServerCapabilities }
  | undefined;
export function rememberCapabilities(value: {
  families?: unknown[];
  capabilities?: Partial<ServerCapabilities>;
}) {
  snapshot = {
    token: state.token,
    families: value.families?.length ?? 0,
    capabilities: {
      recordDateRange: value.capabilities?.recordDateRange === true,
      reminderDelete: value.capabilities?.reminderDelete === true,
      recordSubmissionLookup:
        value.capabilities?.recordSubmissionLookup === true,
      monthlyStats: value.capabilities?.monthlyStats === true,
      stoolStats: value.capabilities?.stoolStats === true,
    },
  };
}
export function serverCapabilities(): ServerCapabilities {
  return snapshot?.token === state.token
    ? snapshot.capabilities
    : {
        recordDateRange: false,
        reminderDelete: false,
        recordSubmissionLookup: false,
        monthlyStats: false,
        stoolStats: false,
      };
}
export function familyCount() {
  return snapshot?.token === state.token ? snapshot.families : 0;
}
