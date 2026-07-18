import { describe, expect, it } from "vitest";
import { HevyApiError, HevyClient } from "../src/client.js";
import { stubFetch } from "./helpers.js";

function makeClient(fetchFn: typeof fetch) {
  return new HevyClient({ apiKey: "test-key", fetchFn });
}

describe("HevyClient requests", () => {
  it("GETs from the Hevy base URL with the api-key header", async () => {
    let seen: { url?: URL; init?: RequestInit } = {};
    const client = makeClient(
      stubFetch((url, init) => {
        seen = { url, init };
        return { body: { data: { id: "u1" } } };
      }),
    );
    const result = await client.get("/v1/user/info");
    expect(seen.url?.origin).toBe("https://api.hevyapp.com");
    expect(seen.url?.pathname).toBe("/v1/user/info");
    expect(new Headers(seen.init?.headers).get("api-key")).toBe("test-key");
    expect(result).toEqual({ data: { id: "u1" } });
  });

  it("serializes query params, omitting undefined", async () => {
    let seen: URL | undefined;
    const client = makeClient(
      stubFetch((url) => {
        seen = url;
        return { body: {} };
      }),
    );
    await client.get("/v1/workouts", {
      page: 2,
      pageSize: 10,
      since: undefined,
    });
    expect(seen?.searchParams.get("page")).toBe("2");
    expect(seen?.searchParams.get("pageSize")).toBe("10");
    expect(seen?.searchParams.has("since")).toBe(false);
  });

  it("POSTs a JSON body with content-type header", async () => {
    let seen: RequestInit | undefined;
    const client = makeClient(
      stubFetch((_url, init) => {
        seen = init;
        return { status: 201, body: { id: "w1" } };
      }),
    );
    await client.post("/v1/workouts", { workout: { title: "Legs" } });
    expect(seen?.method).toBe("POST");
    expect(new Headers(seen?.headers).get("content-type")).toBe(
      "application/json",
    );
    expect(JSON.parse(String(seen?.body))).toEqual({
      workout: { title: "Legs" },
    });
  });
});

describe("HevyClient error mapping", () => {
  async function errorFor(status: number, body: unknown = {}) {
    const client = makeClient(stubFetch(() => ({ status, body })));
    try {
      await client.get("/v1/workouts/abc");
      throw new Error("expected HevyApiError");
    } catch (err) {
      return err as HevyApiError;
    }
  }

  it("maps 401 to an API key message", async () => {
    const err = await errorFor(401);
    expect(err).toBeInstanceOf(HevyApiError);
    expect(err.status).toBe(401);
    expect(err.message).toMatch(/HEVY_API_KEY/);
  });

  it("maps 403 to a Hevy Pro message", async () => {
    expect((await errorFor(403)).message).toMatch(/Hevy Pro/);
  });

  it("maps 404 to a not-found message naming the path", async () => {
    expect((await errorFor(404)).message).toMatch(/\/v1\/workouts\/abc/);
  });

  it("maps 429 to a rate-limit message", async () => {
    expect((await errorFor(429)).message).toMatch(/[Rr]ate limit/);
  });

  it("includes the response detail on 400", async () => {
    const err = await errorFor(400, {
      error: "reps must be a positive integer",
    });
    expect(err.message).toMatch(/reps must be a positive integer/);
  });

  it("includes the response detail on 409", async () => {
    const err = await errorFor(409, { error: "measurement already exists" });
    expect(err.message).toMatch(/measurement already exists/);
  });
});
