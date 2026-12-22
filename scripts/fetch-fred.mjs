import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';

const ids = ['DGS10', 'SOFR', 'DPRIME', 'MORTGAGE30US'];
const key = process.env.FRED_API_KEY?.trim();
const destination = new URL('../data/rates.json', import.meta.url);
const isoDay = date => date.toISOString().slice(0, 10);

function yearsBefore(date, years) {
  const result = new Date(date);
  result.setUTCFullYear(date.getUTCFullYear() - years);
  // Use February 28 if the comparison year has no leap day.
  if (result.getUTCMonth() !== date.getUTCMonth()) result.setUTCDate(0);
  return isoDay(result);
}

function summarize(rows) {
  const observations = rows
    .filter(({ value }) => value !== '.')
    .map(({ date, value }) => ({ date, value: Number.parseFloat(value) }))
    .sort((a, b) => a.date.localeCompare(b.date));

  for (const { date, value } of observations) {
    if (!Number.isFinite(value) || isoDay(new Date(date)) !== date) {
      throw new Error('Invalid observation');
    }
  }

  const { date: latestDate, value: latest } = observations.at(-1);
  const asOf = new Date(latestDate);
  function changeSince(day) {
    // Use the closest published value on or before each calendar cutoff.
    const previous = observations.findLast(point => point.date <= day);
    if (!previous) throw new Error('Incomplete history');
    return Math.round((latest - previous.value) * 100);
  }

  return {
    latest,
    latestDate,
    change30d: changeSince(isoDay(new Date(asOf.getTime() - 30 * 86400000))),
    change1y: changeSince(yearsBefore(asOf, 1)),
    observations
  };
}

async function fetchSeries(id, start) {
  const url = new URL('https://api.stlouisfed.org/fred/series/observations');
  url.search = new URLSearchParams({
    series_id: id, api_key: key, file_type: 'json', observation_start: start
  });

  // Never log request URLs, raw responses or network errors containing the key.
  let status;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    status = response.status;
    if (!response.ok) throw new Error();
    const data = await response.json();
    return [id, summarize(data.observations)];
  } catch {
    const reason = !status ? 'network or timeout' : status === 200 ? 'invalid data' : `HTTP ${status}`;
    throw new Error(`FRED request failed for ${id} (${reason}). Snapshot preserved.`);
  }
}

async function update() {
  if (!key) throw new Error('Set the FRED_API_KEY environment variable before updating.');
  const start = yearsBefore(new Date(), 5);
  const series = Object.fromEntries(await Promise.all(ids.map(id => fetchSeries(id, start))));

  let previous;
  try {
    previous = JSON.parse(await readFile(destination, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
  if (previous?.isSample === false && JSON.stringify(previous.series) === JSON.stringify(series)) {
    console.log('No observation changes.');
    return;
  }

  const snapshot = { lastUpdated: new Date().toISOString(), isSample: false, series };
  const temp = new URL(`rates-${process.pid}.tmp`, destination);
  await mkdir(new URL('.', destination), { recursive: true });
  await writeFile(temp, JSON.stringify(snapshot, null, 2) + '\n');
  await rename(temp, destination);
  console.log('Updated data/rates.json.');
}

update().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
