import { timingSafeEqual } from "node:crypto";
import { mapLedger } from "./migration-plan";
import { insertLedgerRows } from "./rows";
import { readLedger, replaceLedger } from "./ledger-store";
import type { Ledger } from "../../src/domain/ledger";
import { randomUUID, randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { hashPassword, checkPassword, validPassword } from "../passwords";
import { AppError, digest } from "../store";
import { emptyLedger, normalizeLedger } from "../../src/domain/ledger";
import { inTransaction } from "./transaction";

export class PostgresStore {
  constructor(private pool: Pool) {}

  async register(
    email: string,
    name: string,
    password: string,
    timeZone = "UTC",
  ) {
    if (
      typeof email !== "string" ||
      email.length > 254 ||
      !/^\S+@\S+\.\S+$/.test(email) ||
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 120 ||
      typeof password !== "string" ||
      password.length < 12 ||
      password.length > 128
    ) {
      throw new AppError(
        400,
        "Use a valid email, name, and a password of 12–128 characters.",
      );
    }

    const initial = emptyLedger();
    initial.timeZone = timeZone;

    try {
      normalizeLedger(initial);
    } catch {
      throw new AppError(400, "Choose a valid timezone.");
    }

    const user = {
      id: randomUUID(),
      email: email.trim().toLowerCase(),
      name: name.trim(),
      emailVerified:
        process.env.NODE_ENV === "development" &&
        process.env.DB_DRIVER === "postgres" &&
        process.env.LOCAL_SKIP_EMAIL_VERIFICATION === "true",
    };

    const hashed = await hashPassword(password);

    try {
      await inTransaction(this.pool, async (client) => {
        await client.query(
          "INSERT INTO users(id,email,name,password,verified_at) VALUES($1,$2,$3,$4,$5)",
          [
            user.id,
            user.email,
            user.name,
            hashed,
            user.emailVerified ? Date.now() : null,
          ],
        );

        await client.query(
          "INSERT INTO ledgers(id,owner,kind,version,time_zone) VALUES($1,$2,$3,$4,$5)",
          [`personal:${user.id}`, user.id, "personal", 1, initial.timeZone],
        );
      });

      return user;
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        throw new AppError(
          409,
          "Unable to create this account. Try signing in.",
        );
      }
      throw error;
    }
  }

  async login(email: string, password: string) {
    if (
      typeof email !== "string" ||
      email.length > 254 ||
      typeof password !== "string" ||
      password.length > 128
    ) {
      throw new AppError(401, "Email or password is incorrect.");
    }

    const {
      rows: [row],
    } = await this.pool.query("SELECT * FROM users WHERE email=$1", [
      email.trim().toLowerCase(),
    ]);

    if (!(await checkPassword(password, row?.password))) {
      throw new AppError(401, "Email or password is incorrect.");
    }

    const {
      rows: [current],
    } = await this.pool.query(
      "SELECT password,verified_at,auth_version FROM users WHERE id=$1",
      [row.id],
    );

    if (!current || current.password !== row.password) {
      throw new AppError(401, "Credentials changed. Sign in again.");
    }

    if (!current.verified_at) {
      throw new AppError(403, "Verify your email before signing in.");
    }

    if (!row.password.startsWith("scrypt-v2:")) {
      const upgraded = await hashPassword(password);
      const result = await this.pool.query(
        "UPDATE users SET password=$1 WHERE id=$2 AND password=$3 AND auth_version=$4",
        [upgraded, row.id, row.password, current.auth_version],
      );

      if (result.rowCount !== 1) {
        throw new AppError(401, "Credentials changed. Sign in again.");
      }
    }

    return {
      id: row.id,
      email: row.email,
      name: row.name,
      emailVerified: true,
      authVersion: Number(current.auth_version),
    };
  }

  async session(userId: string, expectedVersion?: number) {
    return inTransaction(this.pool, async (client) => {
      const {
        rows: [user],
      } = await client.query(
        "SELECT verified_at,auth_version FROM users WHERE id=$1 FOR UPDATE",
        [userId],
      );

      if (
        !user ||
        (expectedVersion !== undefined &&
          Number(user.auth_version) !== expectedVersion)
      ) {
        throw new AppError(401, "Credentials changed. Sign in again.");
      }

      if (!user.verified_at) {
        throw new AppError(403, "Verify your email before signing in.");
      }

      await client.query("DELETE FROM sessions WHERE expires<$1", [Date.now()]);

      const token = randomBytes(32).toString("hex");

      await client.query(
        "INSERT INTO sessions(hash,user_id,expires) VALUES($1,$2,$3)",
        [digest(token), userId, Date.now() + 7 * 86400000],
      );

      return token;
    });
  }

  async user(token: string) {
    if (!/^[a-f0-9]{64}$/.test(token)) {
      throw new AppError(401, "Sign in to continue.");
    }

    const {
      rows: [user],
    } = await this.pool.query(
      "SELECT users.id,email,name FROM users JOIN sessions ON users.id=sessions.user_id WHERE hash=$1 AND expires>$2 AND verified_at IS NOT NULL",
      [digest(token), Date.now()],
    );

    if (!user) {
      throw new AppError(401, "Sign in to continue.");
    }

    return user as { id: string; email: string; name: string };
  }

  async logout(token: string) {
    await this.pool.query("DELETE FROM sessions WHERE hash=$1", [
      digest(token),
    ]);
  }

  async issueEmailToken(
    email: string,
    purpose: "verify" | "reset",
    now = Date.now(),
  ) {
    if (typeof email !== "string" || email.length > 254) return null;

    return inTransaction(this.pool, async (client) => {
      const {
        rows: [user],
      } = await client.query(
        "SELECT id,email,verified_at FROM users WHERE email=$1 FOR UPDATE",
        [email.trim().toLowerCase()],
      );

      if (!user || (purpose === "verify" && user.verified_at)) {
        return null;
      }

      const token = randomBytes(32).toString("hex");

      await client.query(
        "DELETE FROM email_tokens WHERE expires<=$1 OR (user_id=$2 AND purpose=$3)",
        [now, user.id, purpose],
      );

      await client.query(
        "INSERT INTO email_tokens(hash,user_id,purpose,expires) VALUES($1,$2,$3,$4)",
        [
          digest(token),
          user.id,
          purpose,
          now + (purpose === "verify" ? 86400000 : 1800000),
        ],
      );

      return { token, email: user.email, userId: user.id };
    });
  }

  async discardEmailToken(token: string) {
    await this.pool.query("DELETE FROM email_tokens WHERE hash=$1", [
      digest(token),
    ]);
  }

  private async completeEmailAction(
    token: string,
    purpose: "verify" | "reset",
    password: string,
    now: number,
  ) {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
      throw new AppError(400, "This link is invalid or expired.");
    }

    if (purpose === "reset" && !validPassword(password)) {
      throw new AppError(400, "Use a password of 12–128 characters.");
    }

    return inTransaction(this.pool, async (client) => {
      const {
        rows: [user],
      } = await client.query(
        "SELECT users.id,users.email,users.password FROM users JOIN email_tokens ON users.id=email_tokens.user_id WHERE email_tokens.hash=$1 AND purpose=$2 AND expires>$3 FOR UPDATE OF users",
        [digest(token), purpose, Math.max(now, Date.now())],
      );

      if (!user) {
        throw new AppError(400, "This link is invalid or expired.");
      }

      if (purpose === "verify") {
        if (!(await checkPassword(password, user.password))) {
          throw new AppError(400, "The account password is incorrect.");
        }
      }

      const removed = await client.query(
        "DELETE FROM email_tokens WHERE hash=$1 AND user_id=$2 AND purpose=$3 AND expires>$4",
        [digest(token), user.id, purpose, Math.max(now, Date.now())],
      );

      if (removed.rowCount !== 1) {
        throw new AppError(400, "This link is invalid or expired.");
      }

      if (purpose === "reset") {
        const hashed = await hashPassword(password);

        await client.query(
          "UPDATE users SET password=$1,verified_at=COALESCE(verified_at,$2),auth_version=auth_version+1 WHERE id=$3",
          [hashed, now, user.id],
        );
      } else {
        await client.query(
          "UPDATE users SET verified_at=COALESCE(verified_at,$1),auth_version=auth_version+1 WHERE id=$2",
          [now, user.id],
        );
      }

      await client.query("DELETE FROM sessions WHERE user_id=$1", [user.id]);

      await client.query("DELETE FROM email_tokens WHERE user_id=$1", [
        user.id,
      ]);

      return { email: user.email };
    });
  }

  async verifyEmail(token: string, password: string, now = Date.now()) {
    await this.completeEmailAction(token, "verify", password, now);
  }

  async resetPassword(token: string, password: string, now = Date.now()) {
    return this.completeEmailAction(token, "reset", password, now);
  }

  async rateLimit(key: string, max: number, windowMs = 15 * 60000) {
    const now = Date.now();
    const hashed = digest(key);

    const count = await inTransaction(this.pool, async (client) => {
      await client.query("LOCK TABLE auth_limits IN SHARE ROW EXCLUSIVE MODE");

      await client.query("DELETE FROM auth_limits WHERE expires<=$1", [now]);

      const existing = await client.query(
        "SELECT 1 FROM auth_limits WHERE key=$1",
        [hashed],
      );

      if (!existing.rowCount) {
        const result = await client.query(
          "SELECT count(*) AS n FROM auth_limits",
        );

        if (Number(result.rows[0].n) >= 20000) {
          throw new AppError(429, "Authentication is busy. Try again later.");
        }
      }

      const result = await client.query(
        "INSERT INTO auth_limits(key,count,expires) VALUES($1,1,$2) ON CONFLICT(key) DO UPDATE SET count=auth_limits.count+1 RETURNING count",
        [hashed, now + windowMs],
      );

      return Number(result.rows[0].count);
    });

    if (count > max) {
      throw new AppError(429, "Too many attempts. Try again later.");
    }
  }

  async read(id: string, userId: string) {
    return inTransaction(this.pool, async (client) => {
      const result = await readLedger(client, id, userId);

      if (!result) {
        throw new AppError(404, "Workspace not found or access denied.");
      }

      return result;
    });
  }

  async write(id: string, userId: string, ledger: Ledger, version: number) {
    return inTransaction(this.pool, async (client) => {
      const {
        rows: [head],
      } = await client.query(
        "SELECT version FROM ledgers WHERE id=$1 FOR UPDATE",
        [id],
      );

      const access = await client.query(
        "SELECT 1 FROM ledgers WHERE id=$1 AND (owner=$2 OR EXISTS(SELECT 1 FROM members WHERE ledger_id=$1 AND user_id=$2))",
        [id, userId],
      );

      if (!head || !access.rowCount) {
        throw new AppError(404, "Workspace not found or access denied.");
      }

      if (!Number.isSafeInteger(version) || version < 1) {
        throw new AppError(400, "A valid workspace revision is required.");
      }

      let clean: Ledger;
      const now = new Date();

      try {
        clean = normalizeLedger(ledger, now);
      } catch (error) {
        throw new AppError(400, (error as Error).message);
      }

      if (Number(head.version) !== version) {
        throw new AppError(
          409,
          "This workspace changed elsewhere. Export your backup, reload the latest version, and retry.",
        );
      }

      const result = await replaceLedger(
        client,
        id,
        userId,
        clean,
        version,
        now,
      );

      if (!result) {
        throw new AppError(
          409,
          "This workspace changed elsewhere. Reload and retry.",
        );
      }

      return result;
    });
  }

  async createRoom(userId: string, ledger: Ledger) {
    const now = new Date();
    let clean: Ledger;

    try {
      clean = normalizeLedger(ledger, now);
    } catch (error) {
      throw new AppError(400, (error as Error).message);
    }

    const id = randomUUID();
    const token = randomBytes(32).toString("hex");
    const mapped = mapLedger(id, clean, now);

    return inTransaction(this.pool, async (client) => {
      await client.query(
        "INSERT INTO ledgers(id,owner,kind,version,invite,time_zone) VALUES($1,$2,'room',1,$3,$4)",
        [id, userId, digest(token), mapped.timeZone],
      );

      await insertLedgerRows(client, mapped);

      return {
        roomId: id,
        invitation: `${id}.${token}`,
        ledger: clean,
        version: 1,
      };
    });
  }

  async join(id: string, userId: string, token?: string) {
    return inTransaction(this.pool, async (client) => {
      const {
        rows: [room],
      } = await client.query(
        "SELECT owner,invite FROM ledgers WHERE id=$1 AND kind='room' FOR UPDATE",
        [id],
      );

      if (!room) {
        throw new AppError(404, "Invitation not recognized.");
      }

      const member = await client.query(
        "SELECT 1 FROM members WHERE ledger_id=$1 AND user_id=$2",
        [id, userId],
      );

      if (room.owner !== userId && !member.rowCount) {
        if (
          typeof token !== "string" ||
          !/^[a-f0-9]{64}$/.test(token) ||
          typeof room.invite !== "string" ||
          !/^[a-f0-9]{64}$/.test(room.invite) ||
          !timingSafeEqual(
            Buffer.from(digest(token), "hex"),
            Buffer.from(room.invite, "hex"),
          )
        ) {
          throw new AppError(403, "A valid private invitation is required.");
        }

        await client.query(
          "INSERT INTO members(ledger_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
          [id, userId],
        );
      }

      const result = await readLedger(client, id, userId);

      if (!result) {
        throw new AppError(404, "Workspace not found or access denied.");
      }

      return result;
    });
  }

  async rotateInvite(id: string, userId: string) {
    const token = randomBytes(32).toString("hex");

    const result = await this.pool.query(
      "UPDATE ledgers SET invite=$1 WHERE id=$2 AND owner=$3 AND kind='room'",
      [digest(token), id, userId],
    );

    if (!result.rowCount) {
      throw new AppError(403, "Only the room owner can issue invitations.");
    }

    return { invitation: `${id}.${token}` };
  }

  async revoke(id: string, owner: string, userId: string) {
    await inTransaction(this.pool, async (client) => {
      const {
        rows: [room],
      } = await client.query(
        "SELECT owner FROM ledgers WHERE id=$1 AND kind='room' FOR UPDATE",
        [id],
      );

      if (!room) {
        throw new AppError(404, "Workspace not found or access denied.");
      }

      const access = await client.query(
        "SELECT 1 FROM members WHERE ledger_id=$1 AND user_id=$2",
        [id, owner],
      );

      if (room.owner !== owner && !access.rowCount) {
        throw new AppError(404, "Workspace not found or access denied.");
      }

      if (room.owner !== owner || userId === owner) {
        throw new AppError(403, "Only the owner can remove another member.");
      }

      await client.query(
        "DELETE FROM members WHERE ledger_id=$1 AND user_id=$2",
        [id, userId],
      );

      await client.query("UPDATE ledgers SET invite=NULL WHERE id=$1", [id]);
    });
  }

  async roomsForUser(userId: string) {
    const { rows } = await this.pool.query(
      "SELECT id,owner FROM ledgers WHERE kind='room' AND (owner=$1 OR EXISTS(SELECT 1 FROM members WHERE ledger_id=ledgers.id AND user_id=$1))",
      [userId],
    );

    return rows.map((row) => ({
      id: String(row.id),
      owner: row.owner === userId,
    }));
  }

  async members(id: string, owner: string) {
    return inTransaction(this.pool, async (client) => {
      const {
        rows: [room],
      } = await client.query(
        "SELECT owner FROM ledgers WHERE id=$1 AND kind='room' FOR SHARE",
        [id],
      );

      if (!room) {
        throw new AppError(404, "Workspace not found or access denied.");
      }

      const access = await client.query(
        "SELECT 1 FROM members WHERE ledger_id=$1 AND user_id=$2",
        [id, owner],
      );

      if (room.owner !== owner && !access.rowCount) {
        throw new AppError(404, "Workspace not found or access denied.");
      }

      if (room.owner !== owner) {
        throw new AppError(403, "Only the owner can manage members.");
      }

      const { rows } = await client.query(
        "SELECT users.id,users.name,users.email FROM users JOIN members ON members.user_id=users.id WHERE ledger_id=$1",
        [id],
      );

      return rows as {
        id: string;
        name: string;
        email: string;
      }[];
    });
  }

  async ready() {
    const expected = [
      "users",
      "sessions",
      "email_tokens",
      "auth_limits",
      "ledgers",
      "members",
      "budgets",
      "transactions",
      "bills",
      "financial_accounts",
      "budget_transfers",
    ];
    const { rows } = await this.pool.query(
      `SELECT c.relname AS tablename, c.relrowsecurity AS rowsecurity,
        NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid) AS no_policies,
        NOT EXISTS (
          SELECT 1 FROM aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
          WHERE a.grantee=0
        ) AND NOT EXISTS (
          SELECT 1 FROM pg_attribute col
          CROSS JOIN LATERAL aclexplode(col.attacl) a
          WHERE col.attrelid=c.oid AND a.grantee=0
        ) AND NOT EXISTS (
          SELECT 1 FROM pg_roles r WHERE r.rolname IN ('anon','authenticated')
          AND (has_table_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            OR has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))
        ) AS no_browser_grants
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r' AND c.relname=ANY($1::text[])`,
      [expected],
    );
    return (
      rows.length === expected.length &&
      rows.every(
        (row) =>
          row.rowsecurity === true &&
          row.no_policies === true &&
          row.no_browser_grants === true,
      )
    );
  }

  async close() {
    await this.pool.end();
  }
}
