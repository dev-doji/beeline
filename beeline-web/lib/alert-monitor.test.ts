import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

test("the worker batches wallet rules by mint, deduplicates alerts and ignores old trades", () => {
  const directory = mkdtempSync(join(tmpdir(), "beeline-monitor-"));
  const file = join(directory, "alerts.sqlite");
  const mint = "So11111111111111111111111111111111111111112";
  function tick(price: string, age = 0) {
    const mock = `globalThis.fetch=async (url) => {
      const mints=String(url).split("/").at(-1).split(",");
      if(mints.length!==1 || mints[0]!==${JSON.stringify(mint)}) throw new Error("Unexpected price request");
      return Response.json({data:[{attributes:{address:mints[0],symbol:"SOL",price_usd:${JSON.stringify(price)},last_trade_timestamp:Math.floor(Date.now()/1000)-${age}}}]});
    }`;
    const output = spawnSync(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(mock), "scripts/monitor.ts", "--once"], {
      env: { ...process.env, ALERT_DB_PATH: file, COINGECKO_API_KEY: "fixture", VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "", RESEND_API_KEY: "" },
      encoding: "utf8", timeout: 10_000,
    });
    assert.equal(output.status, 0, output.stderr);
    assert.doesNotMatch(output.stderr, /Monitor tick failed|Price check skipped/);
  }
  try {
    tick("150");
    const db = new DatabaseSync(file);
    try {
      const insert = db.prepare("INSERT INTO watches(device,wallet,mint,symbol,mode,value,baseline,target) VALUES(?,?,?,?,?,?,?,?)");
      for (const device of ["device-a", "device-b"]) insert.run(device, "wallet", mint, "SOL", "drop", "15", "150", "127.5");
      const count = () => db.prepare("SELECT count(*) AS total FROM events").get()?.total;
      tick("127.50");
      assert.equal(count(), 2);
      const observed = db.prepare("SELECT DISTINCT observed_price FROM events").all();
      assert.deepEqual(observed.map(event => event.observed_price), ["127.50"]);
      tick("120");
      assert.equal(count(), 2);
      tick("150");
      tick("120", 1800);
      assert.equal(count(), 2);
      tick("127.49");
      assert.equal(count(), 4);
      db.prepare("INSERT INTO watches(device,wallet,mint,symbol,mode,value,baseline,target,upper,sell_low,sell_high,receive_low,receive_high) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run("two-way", "wallet", mint, "SOL", "band", "130", "", "130", "170", 75, 25, "downside-destination", "upside-destination");
      tick("130");
      tick("129");
      tick("170");
      tick("171");
      tick("150");
      tick("130");
      const outcomes = db.prepare("SELECT observed_price, sell_percent, receive_mint, message FROM events WHERE device=? ORDER BY id").all("two-way");
      assert.deepEqual(outcomes.map(event => [event.observed_price, event.sell_percent, event.receive_mint]), [["130", 75, "downside-destination"], ["170", 25, "upside-destination"], ["130", 75, "downside-destination"]]);
      assert.match(String(outcomes[0].message), /downside target/);
      assert.match(String(outcomes[1].message), /upside target/);
      assert.equal(db.prepare("SELECT count(*) AS total FROM delivery").get()?.total, 0);
    } finally { db.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
