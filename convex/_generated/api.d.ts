/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as authHelpers from "../authHelpers.js";
import type * as crons from "../crons.js";
import type * as entries from "../entries.js";
import type * as http from "../http.js";
import type * as mcpTokens from "../mcpTokens.js";
import type * as push from "../push.js";
import type * as pushData from "../pushData.js";
import type * as reminderSchedule from "../reminderSchedule.js";
import type * as retention from "../retention.js";
import type * as send from "../send.js";
import type * as sendTargets from "../sendTargets.js";
import type * as transcription from "../transcription.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  authHelpers: typeof authHelpers;
  crons: typeof crons;
  entries: typeof entries;
  http: typeof http;
  mcpTokens: typeof mcpTokens;
  push: typeof push;
  pushData: typeof pushData;
  reminderSchedule: typeof reminderSchedule;
  retention: typeof retention;
  send: typeof send;
  sendTargets: typeof sendTargets;
  transcription: typeof transcription;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
