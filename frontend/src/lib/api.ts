const rawBaseUrl = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, "");

const WAKE_UP_STATUSES = new Set([502, 503, 504]);

/**
 * Sends a lightweight health ping to wake up the Render backend if it is sleeping.
 */
export async function wakeUpBackend(timeoutMs = 60000): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${API_BASE_URL}/`, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function waitForBackend(maxWaitMs = 60000, intervalMs = 3000): Promise<boolean> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    const ok = await wakeUpBackend(10000);
    if (ok) return true;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return false;
}

async function fetchWithWakeRetry(
  url: string,
  init: RequestInit,
  onWakingUp?: () => void
): Promise<Response> {
  try {
    const response = await fetch(url, init);
    if (!WAKE_UP_STATUSES.has(response.status)) {
      return response;
    }
  } catch (err: any) {
    const isNetworkError =
      err?.name === "TypeError" &&
      (err.message === "Failed to fetch" || err.message.includes("fetch"));
    if (!isNetworkError) throw err;
  }

  // Backend is likely cold-starting on Render; wait for it to wake and retry once.
  onWakingUp?.();
  const awake = await waitForBackend(60000, 3000);
  if (!awake) {
    throw new Error(
      `Unable to reach backend (${API_BASE_URL}). If Render was asleep, please wait 30 seconds and try again.`
    );
  }

  return fetch(url, init);
}

export async function analyzeResume(formData: FormData, onWakingUp?: () => void) {
  try {
    const response = await fetchWithWakeRetry(
      `${API_BASE_URL}/api/resumes/upload`,
      {
        method: "POST",
        body: formData,
      },
      onWakingUp
    );
    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.detail || "Failed to analyze resume. Please try again.");
    }
    return response.json();
  } catch (err: any) {
    if (err.name === "TypeError" && (err.message === "Failed to fetch" || err.message.includes("fetch"))) {
      throw new Error(
        `Unable to reach backend (${API_BASE_URL}). If Render was asleep, please wait 30 seconds for it to wake up and try again.`
      );
    }
    throw err;
  }
}

export async function rewriteBullet(
  originalText: string,
  recommendation: string,
  onWakingUp?: () => void
) {
  try {
    const response = await fetchWithWakeRetry(
      `${API_BASE_URL}/api/resumes/rewrite`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ original_text: originalText, recommendation }),
      },
      onWakingUp
    );
    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.detail || "Failed to generate rewrite.");
    }
    return response.json();
  } catch (err: any) {
    if (err.name === "TypeError" && (err.message === "Failed to fetch" || err.message.includes("fetch"))) {
      throw new Error(`Unable to connect to ${API_BASE_URL}.`);
    }
    throw err;
  }
}

export async function fetchHistory(userId: string) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/resumes/history?user_id=${userId}`);
    return response.json();
  } catch {
    return { history: [] };
  }
}

