CREATE TABLE IF NOT EXISTS payouts (key TEXT, asset TEXT, last INTEGER, upto INTEGER, pending TEXT, PRIMARY KEY (key, asset));
CREATE TABLE IF NOT EXISTS payout_log (chain TEXT, asset TEXT, amount REAL, address TEXT, hash TEXT, at INTEGER);
CREATE TABLE IF NOT EXISTS payout_lock (chain TEXT PRIMARY KEY, until INTEGER);

CREATE TABLE IF NOT EXISTS grants(network TEXT, address TEXT, miners INTEGER, boost INTEGER, turbo_until INTEGER, blocked INTEGER, since INTEGER, PRIMARY KEY(network,address));
