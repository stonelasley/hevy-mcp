const BASE_URL = "https://api.hevyapp.com";

export class HevyApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "HevyApiError";
    this.status = status;
  }
}

export interface HevyClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

export type Query = Record<string, string | number | undefined>;

export interface PaginatedResult<T> {
  items: T[];
  total_fetched: number;
  has_more: boolean;
}

export class HevyClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: HevyClientOptions) {
    this.apiKey = options.apiKey;
    this.baseUrl = options.baseUrl ?? BASE_URL;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  get(path: string, query?: Query): Promise<unknown> {
    return this.request("GET", path, { query });
  }

  post(path: string, body: unknown): Promise<unknown> {
    return this.request("POST", path, { body });
  }

  put(path: string, body: unknown): Promise<unknown> {
    return this.request("PUT", path, { body });
  }

  /** Fetch up to `limit` items from a paged Hevy list endpoint.
   * Always requests pageSize=10 (the API max); mixing page sizes would
   * corrupt page numbering. */
  async paginate<T>(
    path: string,
    itemsKey: string,
    opts: { limit: number; query?: Query },
  ): Promise<PaginatedResult<T>> {
    const items: T[] = [];
    let page = 1;
    let pageCount = 1;
    let truncatedLastPage = false;
    let reachedEnd = false;
    while (items.length < opts.limit && page <= pageCount) {
      const data = (await this.get(path, {
        ...opts.query,
        page,
        pageSize: 10,
      })) as Record<string, unknown>;
      pageCount = typeof data.page_count === "number" ? data.page_count : page;
      const pageItems = (data[itemsKey] as T[] | undefined) ?? [];
      if (pageItems.length === 0) {
        reachedEnd = true;
        break;
      }
      const remaining = opts.limit - items.length;
      items.push(...pageItems.slice(0, remaining));
      truncatedLastPage = pageItems.length > remaining;
      page += 1;
    }
    return {
      items,
      total_fetched: items.length,
      has_more: truncatedLastPage || (!reachedEnd && page <= pageCount),
    };
  }

  private async request(
    method: string,
    path: string,
    opts: { query?: Query; body?: unknown },
  ): Promise<unknown> {
    const url = new URL(path, this.baseUrl);
    for (const [key, value] of Object.entries(opts.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const hasBody = opts.body !== undefined;
    const response = await this.fetchFn(url, {
      method,
      headers: {
        "api-key": this.apiKey,
        ...(hasBody ? { "content-type": "application/json" } : {}),
      },
      body: hasBody ? JSON.stringify(opts.body) : undefined,
    });
    if (!response.ok) {
      throw await this.toError(response, method, path);
    }
    if (response.status === 204) return null;
    return response.json();
  }

  private async toError(
    response: Response,
    method: string,
    path: string,
  ): Promise<HevyApiError> {
    const detail = await response.text().catch(() => "");
    const known: Record<number, string> = {
      401: "Invalid or missing HEVY_API_KEY",
      403: "This endpoint requires Hevy Pro",
      404: `Not found: ${method} ${path}`,
      429: "Rate limited by Hevy — retry shortly",
    };
    let message =
      known[response.status] ??
      `Hevy API error ${response.status} on ${method} ${path}`;
    if ((response.status === 400 || response.status === 409) && detail) {
      message = `Hevy rejected the request (${response.status}): ${detail}`;
    }
    return new HevyApiError(message, response.status);
  }
}
