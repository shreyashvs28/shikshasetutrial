# Database CA certificates

`supabase-root-2021.crt` is Supabase's public root CA ("Supabase Root 2021 CA",
valid until 26 Apr 2031). It is public, not a secret. Supabase signs Postgres server
certificates with it, so clients need it to verify the server.

- Source: `https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt`
  (the same file as "Download certificate" in the Supabase dashboard under Database settings)
- SHA-256 fingerprint:
  `80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA`

Used by `../connection.ts`. Before it expires, replace it with the CA Supabase publishes then.
