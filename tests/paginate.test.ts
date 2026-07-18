import { describe, expect, it } from "vitest";
import { HevyClient } from "../src/client.js";
import { stubFetch } from "./helpers.js";

/** Fake dataset of n workouts served in pages of 10. */
function pagedFetch(total: number, capture?: URL[]) {
  const all = Array.from({ length: total }, (_, i) => ({ id: `w${i + 1}` }));
  const pageCount = Math.max(1, Math.ceil(total / 10));
  return stubFetch((url) => {
    capture?.push(url);
    const page = Number(url.searchParams.get("page") ?? "1");
    return {
      body: {
        page,
        page_count: pageCount,
        workouts: all.slice((page - 1) * 10, page * 10),
      },
    };
  });
}

describe("HevyClient.paginate", () => {
  it("returns everything when fewer items than limit exist", async () => {
    const client = new HevyClient({ apiKey: "k", fetchFn: pagedFetch(7) });
    const result = await client.paginate("/v1/workouts", "workouts", {
      limit: 30,
    });
    expect(result.items).toHaveLength(7);
    expect(result.total_fetched).toBe(7);
    expect(result.has_more).toBe(false);
  });

  it("fetches multiple pages with pageSize=10 up to limit", async () => {
    const urls: URL[] = [];
    const client = new HevyClient({
      apiKey: "k",
      fetchFn: pagedFetch(35, urls),
    });
    const result = await client.paginate("/v1/workouts", "workouts", {
      limit: 30,
    });
    expect(result.items).toHaveLength(30);
    expect(result.items[0]).toEqual({ id: "w1" });
    expect(result.items[29]).toEqual({ id: "w30" });
    expect(result.has_more).toBe(true);
    expect(urls).toHaveLength(3);
    expect(urls.every((u) => u.searchParams.get("pageSize") === "10")).toBe(
      true,
    );
  });

  it("slices a partial final page and reports has_more", async () => {
    const client = new HevyClient({ apiKey: "k", fetchFn: pagedFetch(20) });
    const result = await client.paginate("/v1/workouts", "workouts", {
      limit: 15,
    });
    expect(result.items).toHaveLength(15);
    expect(result.items[14]).toEqual({ id: "w15" });
    expect(result.has_more).toBe(true);
  });

  it("forwards extra query params on every page request", async () => {
    const urls: URL[] = [];
    const client = new HevyClient({
      apiKey: "k",
      fetchFn: pagedFetch(12, urls),
    });
    await client.paginate("/v1/workouts", "workouts", {
      limit: 12,
      query: { since: "2024-01-01T00:00:00Z" },
    });
    expect(
      urls.every((u) => u.searchParams.get("since") === "2024-01-01T00:00:00Z"),
    ).toBe(true);
  });

  it("handles an empty account", async () => {
    const client = new HevyClient({ apiKey: "k", fetchFn: pagedFetch(0) });
    const result = await client.paginate("/v1/workouts", "workouts", {
      limit: 10,
    });
    expect(result).toEqual({ items: [], total_fetched: 0, has_more: false });
  });
});
