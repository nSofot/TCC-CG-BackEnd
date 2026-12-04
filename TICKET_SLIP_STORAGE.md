# Ticket payment slip storage

New ticket payment slips are stored in Supabase Storage. The bucket must be private; reviewers access files through the backend's authenticated ticket-order endpoint.

## Supabase setup

1. Create a private Storage bucket named `ticket-payment-slips` (or set `SUPABASE_TICKET_SLIPS_BUCKET` to the bucket name you choose).
2. Set the bucket's maximum file size to 5 MB and allowed content types to `image/jpeg`, `image/png`, `image/webp`, and `application/pdf`.
3. Add `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_TICKET_SLIPS_BUCKET` to the backend environment. The project URL can be copied from the frontend configuration. The frontend `SupaBase_API_Key` is a public anon key; it cannot replace the service role key for this private bucket. Keep the service role key on the backend and never add it to a `VITE_` frontend variable.

The variable names are listed in `.env.example`. Keep the bucket private: the backend checks the user's ticket-review role before retrieving an object, then proxies the file to the control panel.

Existing ticket slips stored in MongoDB or on backend disk continue to use their legacy retrieval paths. Existing slips already missing from disk cannot be recovered by the storage change; they need to be uploaded again.

If the backend has only the project URL and public anon key, new slips remain private in MongoDB until `SUPABASE_SERVICE_ROLE_KEY` is configured. The public key is never used to access private payment slips.
