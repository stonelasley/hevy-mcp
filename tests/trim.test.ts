import { describe, expect, it } from "vitest";
import { trim } from "../src/trim.js";

describe("trim", () => {
  it("drops null, undefined, and empty-string fields recursively", () => {
    const workout = {
      id: "w1",
      title: "Push Day",
      description: null,
      exercises: [
        {
          title: "Bench Press (Barbell)",
          notes: "",
          supersets_id: null,
          sets: [
            {
              index: 0,
              type: "normal",
              weight_kg: 100,
              reps: 8,
              rpe: null,
              distance_meters: null,
            },
          ],
        },
      ],
    };
    expect(trim(workout)).toEqual({
      id: "w1",
      title: "Push Day",
      exercises: [
        {
          title: "Bench Press (Barbell)",
          sets: [{ index: 0, type: "normal", weight_kg: 100, reps: 8 }],
        },
      ],
    });
  });

  it("passes unknown fields through untouched", () => {
    expect(
      trim({ some_future_field: "kept", nested: { also_kept: 1 } }),
    ).toEqual({
      some_future_field: "kept",
      nested: { also_kept: 1 },
    });
  });

  it("keeps zero and false", () => {
    expect(trim({ count: 0, is_private: false })).toEqual({
      count: 0,
      is_private: false,
    });
  });

  it("returns primitives as-is", () => {
    expect(trim("x")).toBe("x");
    expect(trim(42)).toBe(42);
    expect(trim(null)).toBe(null);
  });
});
