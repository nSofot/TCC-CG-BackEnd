import axios from "axios";

const defaultBucket = "ticket-payment-slips";

export function isTicketSlipStorageConfigured() {
  const hasUrl = Boolean(process.env.SUPABASE_URL || process.env.SupaBase_URL);
  const hasServiceKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (hasServiceKey && !hasUrl) {
    throw new Error("Set both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to enable Supabase ticket slip storage.");
  }
  return hasServiceKey;
}

function getStorageConfig() {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.SupaBase_URL)?.replace(/\/+$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = process.env.SUPABASE_TICKET_SLIPS_BUCKET || defaultBucket;

  if (!supabaseUrl && !serviceKey) {
    throw new Error("Ticket slip storage is not configured.");
  }
  if (!supabaseUrl || !serviceKey) {
    throw new Error("Ticket slip storage is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the backend.");
  }

  return {
    bucket,
    serviceKey,
    storageUrl: `${supabaseUrl}/storage/v1`,
  };
}

function storageHeaders(serviceKey, contentType) {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    ...(contentType ? { "Content-Type": contentType } : {}),
  };
}

function encodeObjectPath(objectPath) {
  return objectPath.split("/").map(encodeURIComponent).join("/");
}

function getStorageErrorMessage(error) {
  const status = error.response?.status;
  const detail = error.response?.data?.message || error.response?.data?.error;
  return `Supabase ticket slip storage request failed${status ? ` (${status})` : ""}${detail ? `: ${detail}` : "."}`;
}

export async function uploadTicketSlip(file, objectPath) {
  const { bucket, serviceKey, storageUrl } = getStorageConfig();
  try {
    await axios.post(
      `${storageUrl}/object/${encodeURIComponent(bucket)}/${encodeObjectPath(objectPath)}`,
      file.buffer,
      {
        headers: {
          ...storageHeaders(serviceKey, file.mimetype),
          "Cache-Control": "private, max-age=0",
          "x-upsert": "false",
        },
        maxBodyLength: 6 * 1024 * 1024,
        timeout: 30000,
      }
    );
    return objectPath;
  } catch (error) {
    throw new Error(getStorageErrorMessage(error), { cause: error });
  }
}

export async function downloadTicketSlip(objectPath) {
  const { bucket, serviceKey, storageUrl } = getStorageConfig();
  try {
    const response = await axios.get(
      `${storageUrl}/object/authenticated/${encodeURIComponent(bucket)}/${encodeObjectPath(objectPath)}`,
      {
        headers: storageHeaders(serviceKey),
        responseType: "arraybuffer",
        timeout: 30000,
      }
    );
    return Buffer.from(response.data);
  } catch (error) {
    throw new Error(getStorageErrorMessage(error), { cause: error });
  }
}

export async function deleteTicketSlip(objectPath) {
  const { bucket, serviceKey, storageUrl } = getStorageConfig();
  try {
    await axios.delete(`${storageUrl}/object/${encodeURIComponent(bucket)}`, {
      headers: storageHeaders(serviceKey, "application/json"),
      data: { prefixes: [objectPath] },
      timeout: 15000,
    });
  } catch (error) {
    throw new Error(getStorageErrorMessage(error), { cause: error });
  }
}
