-- Fresh auth (design: fresh-auth r1.2 §2): a session's grant. fresh_until (D1 ms) is when its sign-in stops counting
-- as recent: a re-authentication's reauth_ms plus the grant it got, never past the session's own end; NULL for none
-- (no re-authentication, or ended by End now). fresh_ms is the grant as given, fresh_factor how the person signed in
-- (WorkOS's authentication_method, mapped), fresh_ua the browser's user agent at the grant, for the active-grants list.
ALTER TABLE sessions ADD COLUMN fresh_until INTEGER CHECK (fresh_until IS NULL OR (fresh_until >= 0 AND fresh_until <= 9007199254740991));
ALTER TABLE sessions ADD COLUMN fresh_ms INTEGER CHECK (fresh_ms IS NULL OR (fresh_ms >= 0 AND fresh_ms <= 259200000));
ALTER TABLE sessions ADD COLUMN fresh_factor TEXT CHECK (fresh_factor IS NULL OR fresh_factor IN ('passkey', 'google', 'password', 'magic', 'sso', 'other'));
ALTER TABLE sessions ADD COLUMN fresh_ua TEXT CHECK (fresh_ua IS NULL OR length(CAST(fresh_ua AS BLOB)) <= 320);
