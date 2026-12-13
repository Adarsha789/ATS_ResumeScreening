import {
  boolean, index, integer, jsonb, numeric, pgTable, serial, smallint, text, timestamp, uniqueIndex, varchar, date,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const organizations = pgTable("organizations", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 160 }).notNull(),
  slug: varchar("slug", { length: 180 }).notNull().unique(),
  website: varchar("website", { length: 200 }).notNull().default(""),
  about: text("about").notNull().default(""),
  industry: varchar("industry", { length: 120 }).notNull().default(""),
  city: varchar("city", { length: 120 }).notNull().default(""),
  country: varchar("country", { length: 2 }).notNull().default("NP"),
  blindScreening: boolean("blind_screening").notNull().default(false),
  createdAt: createdAt(),
});

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: varchar("email", { length: 254 }).notNull().unique(), // stored lowercased
  passwordHash: text("password_hash").notNull().default(""),
  fullName: varchar("full_name", { length: 150 }).notNull().default(""),
  phone: varchar("phone", { length: 32 }).notNull().default(""),
  accountType: varchar("account_type", { length: 16 }).notNull().default("candidate"), // candidate | recruiter
  organizationId: integer("organization_id").references(() => organizations.id, { onDelete: "set null" }),
  orgRole: varchar("org_role", { length: 16 }).notNull().default(""), // owner | member
  isActive: boolean("is_active").notNull().default(true),
  isStaff: boolean("is_staff").notNull().default(false),
  lastLogin: timestamp("last_login", { withTimezone: true }),
  dateJoined: timestamp("date_joined", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: varchar("id", { length: 64 }).primaryKey(), // sha256 of the cookie token
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** Set once the user has entered a TOTP code (admin access). */
  otpVerified: boolean("otp_verified").notNull().default(false),
  createdAt: createdAt(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (t) => [index("sessions_user_idx").on(t.userId)]);

export const passwordResets = pgTable("password_resets", {
  id: varchar("id", { length: 64 }).primaryKey(), // sha256 of the emailed token
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

export const totpDevices = pgTable("totp_devices", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 64 }).notNull(),
  secret: varchar("secret", { length: 64 }).notNull(), // base32
  /** Last accepted time step, so a code cannot be replayed. */
  lastStep: integer("last_step").notNull().default(0),
  createdAt: createdAt(),
});

export const jobs = pgTable("jobs", {
  id: serial("id").primaryKey(),
  organizationId: integer("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 160 }).notNull(),
  slug: varchar("slug", { length: 200 }).notNull().unique(),
  department: varchar("department", { length: 120 }).notNull().default(""),
  description: text("description").notNull(),
  employmentType: varchar("employment_type", { length: 16 }).notNull().default("FULL_TIME"),
  workplace: varchar("workplace", { length: 10 }).notNull().default("onsite"),
  city: varchar("city", { length: 120 }).notNull().default(""),
  country: varchar("country", { length: 2 }).notNull().default("NP"),
  salaryMin: integer("salary_min"),
  salaryMax: integer("salary_max"),
  salaryCurrency: varchar("salary_currency", { length: 3 }).notNull().default("NPR"),
  salaryPeriod: varchar("salary_period", { length: 5 }).notNull().default("MONTH"),
  showSalary: boolean("show_salary").notNull().default(true),
  mustHave: text("must_have").notNull().default(""),
  niceToHave: text("nice_to_have").notNull().default(""),
  minYears: numeric("min_years", { precision: 4, scale: 1, mode: "number" }),
  educationLevel: smallint("education_level"),
  weights: jsonb("weights").$type<Record<string, number>>().notNull().default({}),
  status: varchar("status", { length: 10 }).notNull().default("draft"), // draft | open | closed
  publishedAt: timestamp("published_at", { withTimezone: true }),
  validThrough: date("valid_through", { mode: "string" }),
  createdById: integer("created_by_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("jobs_status_published_idx").on(t.status, t.publishedAt), index("jobs_org_idx").on(t.organizationId)]);

/** An uploaded resume file. Owned by a candidate, or by the organization that uploaded it. */
export const resumes = pgTable("resumes", {
  id: serial("id").primaryKey(),
  ownerId: integer("owner_id").references(() => users.id, { onDelete: "cascade" }),
  organizationId: integer("organization_id").references(() => organizations.id, { onDelete: "cascade" }),
  fileKey: varchar("file_key", { length: 255 }).notNull(),
  originalName: varchar("original_name", { length: 255 }).notNull(),
  sha256: varchar("sha256", { length: 64 }).notNull(),
  size: integer("size").notNull().default(0),
  text: text("text").notNull().default(""),
  profile: jsonb("profile").$type<Record<string, unknown>>().notNull().default({}),
  parseError: varchar("parse_error", { length: 255 }).notNull().default(""),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: createdAt(),
}, (t) => [index("resumes_sha_idx").on(t.sha256), index("resumes_owner_idx").on(t.ownerId)]);

export const applications = pgTable("applications", {
  id: serial("id").primaryKey(),
  jobId: integer("job_id").notNull().references(() => jobs.id, { onDelete: "cascade" }),
  resumeId: integer("resume_id").notNull().references(() => resumes.id, { onDelete: "cascade" }),
  resumeSha256: varchar("resume_sha256", { length: 64 }).notNull(),
  candidateId: integer("candidate_id").references(() => users.id, { onDelete: "set null" }),
  name: varchar("name", { length: 150 }).notNull().default(""),
  email: varchar("email", { length: 254 }).notNull().default(""),
  phone: varchar("phone", { length: 32 }).notNull().default(""),
  coverLetter: text("cover_letter").notNull().default(""),
  source: varchar("source", { length: 10 }).notNull().default("applied"), // applied | uploaded
  stage: varchar("stage", { length: 12 }).notNull().default("new"),
  status: varchar("status", { length: 12 }).notNull().default("pending"), // pending | processing | done | failed
  score: smallint("score"),
  result: jsonb("result").$type<Record<string, unknown>>().notNull().default({}),
  error: varchar("error", { length: 255 }).notNull().default(""),
  consentAt: timestamp("consent_at", { withTimezone: true }),
  scoredAt: timestamp("scored_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("unique_resume_per_job").on(t.jobId, t.resumeSha256),
  index("applications_stage_idx").on(t.stage),
  index("applications_status_idx").on(t.status),
  index("applications_score_idx").on(t.score),
  index("applications_candidate_idx").on(t.candidateId),
]);

export const notes = pgTable("notes", {
  id: serial("id").primaryKey(),
  applicationId: integer("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }),
  authorId: integer("author_id").references(() => users.id, { onDelete: "set null" }),
  body: text("body").notNull(),
  createdAt: createdAt(),
}, (t) => [index("notes_app_idx").on(t.applicationId)]);

/** Audit trail of every stage change: who moved whom, when. */
export const stageEvents = pgTable("stage_events", {
  id: serial("id").primaryKey(),
  applicationId: integer("application_id").notNull().references(() => applications.id, { onDelete: "cascade" }),
  fromStage: varchar("from_stage", { length: 12 }).notNull().default(""),
  toStage: varchar("to_stage", { length: 12 }).notNull(),
  actorId: integer("actor_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("stage_events_app_idx").on(t.applicationId)]);

/** Platform-wide document frequencies for BM25 (one row, id 1). Keeps keyword scores stable across runs. */
export const corpusState = pgTable("corpus_state", {
  id: integer("id").primaryKey(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;
export type Organization = typeof organizations.$inferSelect;
export type Job = typeof jobs.$inferSelect;
export type Resume = typeof resumes.$inferSelect;
export type Application = typeof applications.$inferSelect;
