/**
 * The app's Repository. Data is persisted to MySQL via the /api/workspace
 * endpoints (see lib/db/*), with a localStorage cache as an offline fallback.
 *
 * To go back to purely local storage, export `new LocalStorageRepository()`.
 */
import type { Repository } from "./types";
import { ApiRepository } from "./api";
import { LocalStorageRepository } from "./local";

export const repository: Repository = new ApiRepository(new LocalStorageRepository());

export type { Repository } from "./types";
