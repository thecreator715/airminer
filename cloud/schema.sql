CREATE TABLE IF NOT EXISTS wallets(network TEXT, address TEXT, data TEXT, first_seen INTEGER, last_seen INTEGER, PRIMARY KEY(network,address));
CREATE TABLE IF NOT EXISTS grants(network TEXT, address TEXT, miners INTEGER, boost INTEGER, turbo_until INTEGER, blocked INTEGER, since INTEGER, PRIMARY KEY(network,address));
CREATE TABLE IF NOT EXISTS admin_fails(ip TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS passkeys(id TEXT PRIMARY KEY, public_key TEXT, origin TEXT, pw TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS challenges(challenge TEXT PRIMARY KEY, at INTEGER);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, pw TEXT, expires INTEGER);
