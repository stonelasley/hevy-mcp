import { describe, expect, it } from "vitest";
import { connectTestClient, resultText, stubFetch } from "./helpers.js";

const workoutArgs = {
  title: "Friday Leg Day",
  start_time: "2026-07-17T12:00:00Z",
  end_time: "2026-07-17T13:00:00Z",
  exercises: [
    {
      exercise_template_id: "D04AC939",
      sets: [
        { type: "warmup", weight_kg: 60, reps: 10 },
        { type: "normal", weight_kg: 140, reps: 5, rpe: 8.5 },
      ],
    },
  ],
};

describe("workout write tools", () => {
  it("create-workout POSTs the wrapped body and returns the created workout", async () => {
    let seen: { method?: string; body?: unknown } = {};
    const client = await connectTestClient(
      stubFetch((url, init) => {
        if (url.pathname === "/v1/workouts" && init?.method === "POST") {
          seen = { method: init.method, body: JSON.parse(String(init.body)) };
          return {
            status: 201,
            body: { id: "new-w", title: "Friday Leg Day" },
          };
        }
        return undefined;
      }),
    );
    const result = await client.callTool({
      name: "create-workout",
      arguments: workoutArgs,
    });
    expect(seen.body).toEqual({
      workout: { ...workoutArgs, is_private: false },
    });
    expect(JSON.parse(resultText(result)).id).toBe("new-w");
  });

  it("create-workout rejects an invalid rpe before any HTTP call", async () => {
    const fetchStub = stubFetch(() => ({ body: {} }));
    const client = await connectTestClient(fetchStub);
    const bad = {
      ...workoutArgs,
      exercises: [
        {
          exercise_template_id: "D04AC939",
          sets: [{ type: "normal", weight_kg: 100, reps: 5, rpe: 5 }],
        },
      ],
    };
    const result = await client.callTool({
      name: "create-workout",
      arguments: bad,
    });
    expect(result.isError).toBe(true);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("update-workout PUTs to the workout id", async () => {
    let seenPath: string | undefined;
    let seenBody: unknown;
    const client = await connectTestClient(
      stubFetch((url, init) => {
        if (init?.method === "PUT") {
          seenPath = url.pathname;
          seenBody = JSON.parse(String(init.body));
          return { body: { id: "w1", title: "Friday Leg Day" } };
        }
        return undefined;
      }),
    );
    await client.callTool({
      name: "update-workout",
      arguments: { workoutId: "w1", ...workoutArgs },
    });
    expect(seenPath).toBe("/v1/workouts/w1");
    expect(seenBody).toEqual({
      workout: { ...workoutArgs, is_private: false },
    });
  });
});
