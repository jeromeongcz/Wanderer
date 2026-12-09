/**
 * One heavy job at a time: a local video render and a ComfyUI image generation must never run together on a 16 GB Mac.
 * The lock lives in the database (owner + heartbeat), so it holds across requests and is recovered after a restart:
 * a stale heartbeat frees it, and each engine releases its own rows when it recovers.
 */
export function createHeavyLock({store,staleMs=60_000,now=()=>Date.now()}){
  const {get,run,tx}=store;
  store.exec(`CREATE TABLE IF NOT EXISTS heavy_lock (
    id INTEGER PRIMARY KEY CHECK(id=1), kind TEXT NOT NULL, owner TEXT NOT NULL, heartbeat INTEGER NOT NULL)`);
  const live=()=>{
    const row=get('SELECT * FROM heavy_lock WHERE id=1');
    return row&&now()-row.heartbeat<staleMs?row:null;
  };
  return {
    /** True when this owner now holds the lock (or already did). */
    acquire(kind,owner){
      return tx(()=>{
        const row=live();
        if(row&&row.owner!==owner)return false;
        run('INSERT INTO heavy_lock VALUES (1,?,?,?) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,owner=excluded.owner,heartbeat=excluded.heartbeat',kind,owner,now());
        return true;
      });
    },
    beat(owner){run('UPDATE heavy_lock SET heartbeat=? WHERE id=1 AND owner=?',now(),owner);},
    release(owner){run('DELETE FROM heavy_lock WHERE id=1 AND owner=?',owner);},
    releaseKind(kind){run('DELETE FROM heavy_lock WHERE id=1 AND kind=?',kind);},
    /** Hand the lock from one owner to another atomically; false when `owner` does not hold it. */
    transfer(owner,next){return tx(()=>{const row=live();if(!row||row.owner!==owner)return false;run('UPDATE heavy_lock SET owner=?,heartbeat=? WHERE id=1',next,now());return true;});},
    holder(){const row=live();return row?{kind:row.kind,owner:row.owner}:null;},
  };
}
