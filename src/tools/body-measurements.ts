import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { HevyClient } from "../client.js";
import { respond } from "../tool-helpers.js";

const limitParam = z
  .number()
  .int()
  .min(1)
  .max(100)
  .default(10)
  .describe("Maximum number of items to return (1-100, default 10)");

// Shared by create and update: every measurement field is an optional,
// nullable number. Fields from `abdomen` onward have no `_cm` suffix in the
// Hevy API — kept exact.
const measurementFieldsShape = {
  weight_kg: z.number().nullable().optional().describe("Body weight in kg"),
  lean_mass_kg: z.number().nullable().optional().describe("Lean mass in kg"),
  fat_percent: z.number().nullable().optional().describe("Body fat percentage"),
  neck_cm: z
    .number()
    .nullable()
    .optional()
    .describe("Neck circumference in cm"),
  shoulder_cm: z
    .number()
    .nullable()
    .optional()
    .describe("Shoulder circumference in cm"),
  chest_cm: z
    .number()
    .nullable()
    .optional()
    .describe("Chest circumference in cm"),
  left_bicep_cm: z
    .number()
    .nullable()
    .optional()
    .describe("Left bicep circumference in cm"),
  right_bicep_cm: z
    .number()
    .nullable()
    .optional()
    .describe("Right bicep circumference in cm"),
  left_forearm_cm: z
    .number()
    .nullable()
    .optional()
    .describe("Left forearm circumference in cm"),
  right_forearm_cm: z
    .number()
    .nullable()
    .optional()
    .describe("Right forearm circumference in cm"),
  abdomen: z
    .number()
    .nullable()
    .optional()
    .describe("Abdomen circumference in cm"),
  waist: z.number().nullable().optional().describe("Waist circumference in cm"),
  hips: z.number().nullable().optional().describe("Hips circumference in cm"),
  left_thigh: z
    .number()
    .nullable()
    .optional()
    .describe("Left thigh circumference in cm"),
  right_thigh: z
    .number()
    .nullable()
    .optional()
    .describe("Right thigh circumference in cm"),
  left_calf: z
    .number()
    .nullable()
    .optional()
    .describe("Left calf circumference in cm"),
  right_calf: z
    .number()
    .nullable()
    .optional()
    .describe("Right calf circumference in cm"),
};

const dateParam = z
  .string()
  .describe("Measurement date, YYYY-MM-DD (e.g. 2024-08-14)");

export function registerBodyMeasurementTools(
  server: McpServer,
  client: HevyClient,
): void {
  server.registerTool(
    "list-body-measurements",
    {
      title: "List body measurements",
      description:
        "List logged body measurements (weight, body fat, circumferences), most recent first. " +
        "Returns { items, total_fetched, has_more }.",
      inputSchema: { limit: limitParam },
    },
    ({ limit }) =>
      respond(() =>
        client.paginate("/v1/body_measurements", "body_measurements", {
          limit,
        }),
      ),
  );

  server.registerTool(
    "get-body-measurement",
    {
      title: "Get body measurement",
      description: "Get the body measurement entry logged for a single date.",
      inputSchema: { date: dateParam },
    },
    ({ date }) => respond(() => client.get(`/v1/body_measurements/${date}`)),
  );

  server.registerTool(
    "create-body-measurement",
    {
      title: "Create body measurement",
      description:
        "Log a new body measurement entry for a date. All measurement fields are optional " +
        "and in metric units (kg / cm). Fails with a 409 if an entry already exists for that " +
        "date — use update-body-measurement instead in that case.",
      inputSchema: { date: dateParam, ...measurementFieldsShape },
    },
    (args) => respond(() => client.post("/v1/body_measurements", args)),
  );

  server.registerTool(
    "update-body-measurement",
    {
      title: "Update body measurement",
      description:
        "Replace the body measurement entry for a date. ALL fields are overwritten — omitted " +
        "fields are set to null. Fetch the existing entry with get-body-measurement first and " +
        "send every field you want to keep.",
      inputSchema: { date: dateParam, ...measurementFieldsShape },
    },
    ({ date, ...fields }) =>
      respond(() => client.put(`/v1/body_measurements/${date}`, fields)),
  );
}
