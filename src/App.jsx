import { useEffect, useMemo, useState } from 'react'
import './App.css'

const CSV_PATH = '/scattergram.csv'
const MIN_NEIGHBORS = 300
const LOW_SAMPLE_THRESHOLD = 8
const INITIAL_GPA_RADIUS = 0.1
const INITIAL_SAT_RADIUS = 30
const MAX_GPA_RADIUS = 0.5
const MAX_SAT_RADIUS = 200

function parseLine(line) {
  const cells = []
  let value = ''
  let inQuotes = false

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (char === '"') {
      if (inQuotes && line[index + 1] === '"') {
        value += '"'
        index += 1
      } else {
        inQuotes = !inQuotes
      }
      continue
    }

    if (char === ',' && !inQuotes) {
      cells.push(value)
      value = ''
      continue
    }

    value += char
  }

  cells.push(value)
  return cells
}

function parseCsv(text) {
  const lines = text
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  if (lines.length < 2) {
    return []
  }

  const headers = parseLine(lines[0])
  const indexOf = (field) => headers.findIndex((header) => header === field)
  const collegeIndex = indexOf('CollegeName')
  const gpaIndex = indexOf('GPA')
  const satIndex = indexOf('SAT')
  const outcomeIndex = indexOf('Outcome')

  return lines.slice(1).flatMap((line) => {
    const row = parseLine(line)
    const college = row[collegeIndex]?.trim() || ''
    const gpaValue = parseFloat(row[gpaIndex])
    const satValue = parseFloat(row[satIndex])
    const outcome = row[outcomeIndex]?.trim().toLowerCase() || ''
    const accepted = outcome === 'accepted'

    if (!college || Number.isNaN(gpaValue) || Number.isNaN(satValue)) {
      return []
    }

    return [
      {
        college,
        gpa: gpaValue,
        sat: satValue,
        accepted,
      },
    ]
  })
}

function findRecordsInRange(records, targetGpa, targetSat, gpaRadius, satRadius) {
  return records.filter(
    (record) =>
      Math.abs(record.gpa - targetGpa) <= gpaRadius &&
      Math.abs(record.sat - targetSat) <= satRadius,
  )
}

function computeRates(records) {
  const counts = new Map()
  records.forEach((record) => {
    const current = counts.get(record.college) ?? { total: 0, accepted: 0 }
    current.total += 1
    if (record.accepted) {
      current.accepted += 1
    }
    counts.set(record.college, current)
  })
  return counts
}

function classifyRate(rate) {
  if (rate == null) {
    return 'No data'
  }
  if (rate > 0.7) {
    return 'Foundation'
  }
  if (rate > 0.3) {
    return 'Reach'
  }
  return 'Unlikely'
}

function getBadgeClass(rate) {
  if (rate == null) {
    return 'badge neutral'
  }
  if (rate > 0.7) {
    return 'badge success'
  }
  if (rate > 0.3) {
    return 'badge warning'
  }
  return 'badge danger'
}

function getLowSampleNote(total) {
  if (total > 0 && total < LOW_SAMPLE_THRESHOLD) {
    return 'Low sample size'
  }
  return ''
}

function rankSchools(records, targetGpa, targetSat, initialGpaRadius, initialSatRadius) {
  let gpaRadius = initialGpaRadius
  let satRadius = initialSatRadius
  let filtered = findRecordsInRange(records, targetGpa, targetSat, gpaRadius, satRadius)

  while (
    filtered.length < MIN_NEIGHBORS &&
    (gpaRadius < MAX_GPA_RADIUS || satRadius < MAX_SAT_RADIUS)
  ) {
    if (gpaRadius < MAX_GPA_RADIUS) {
      gpaRadius = Math.min(MAX_GPA_RADIUS, gpaRadius + 0.05)
    }
    if (satRadius < MAX_SAT_RADIUS) {
      satRadius = Math.min(MAX_SAT_RADIUS, satRadius + 20)
    }
    filtered = findRecordsInRange(records, targetGpa, targetSat, gpaRadius, satRadius)
  }

  const rates = computeRates(filtered)
  const allColleges = Array.from(new Set(records.map((record) => record.college))).sort()

  const ranked = allColleges.map((college) => {
    const summary = rates.get(college) ?? { total: 0, accepted: 0 }
    const rate = summary.total > 0 ? summary.accepted / summary.total : null
    return {
      college,
      total: summary.total,
      accepted: summary.accepted,
      rate,
      label: classifyRate(rate),
      note: getLowSampleNote(summary.total),
    }
  })

  ranked.sort((a, b) => {
    if (a.rate == null && b.rate == null) return a.college.localeCompare(b.college)
    if (a.rate == null) return 1
    if (b.rate == null) return -1
    const diff = b.rate - a.rate
    return diff !== 0 ? diff : a.college.localeCompare(b.college)
  })

  return {
    ranked,
    info: {
      gpaRadius,
      satRadius,
      filteredCount: filtered.length,
      totalRecords: records.length,
      schoolCount: allColleges.length,
    },
  }
}

function formatPercent(rate) {
  return rate == null ? 'No data' : `${(rate * 100).toFixed(1)}%`
}

function App() {
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [gpa, setGpa] = useState('3.90')
  const [sat, setSat] = useState('1550')
  const [gpaRadius, setGpaRadius] = useState(INITIAL_GPA_RADIUS.toFixed(2))
  const [satRadius, setSatRadius] = useState(INITIAL_SAT_RADIUS.toString())
  const [hideLowSample, setHideLowSample] = useState(false)
  const [analysis, setAnalysis] = useState(null)

  useEffect(() => {
    async function loadCsv() {
      try {
        const response = await fetch(CSV_PATH)
        if (!response.ok) {
          throw new Error(`Unable to load dataset: ${response.statusText}`)
        }
        const text = await response.text()
        const parsed = parseCsv(text)
        setRecords(parsed)
        if (parsed.length === 0) {
          setError('Dataset loaded, but no valid records were found. Check the CSV format.')
        } else {
          setError('')
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error')
      } finally {
        setLoading(false)
      }
    }

    loadCsv()
  }, [])

  const handleSubmit = (event) => {
    event.preventDefault()
    setError('')

    const parsedGpa = parseFloat(gpa.trim())
    const parsedSat = parseFloat(sat.trim())

    if (Number.isNaN(parsedGpa) || parsedGpa < 0 || parsedGpa > 4) {
      setError('Please enter a valid GPA between 0.0 and 4.0.')
      return
    }
    if (Number.isNaN(parsedSat) || parsedSat < 400 || parsedSat > 1600) {
      setError('Please enter a valid SAT score between 400 and 1600.')
      return
    }

    const parsedGpaRadius = parseFloat(gpaRadius.trim())
    const parsedSatRadius = parseFloat(satRadius.trim())

    if (Number.isNaN(parsedGpaRadius) || parsedGpaRadius <= 0 || parsedGpaRadius > MAX_GPA_RADIUS) {
      setError(`Please enter a valid GPA range between 0 and ${MAX_GPA_RADIUS}.`)
      return
    }
    if (Number.isNaN(parsedSatRadius) || parsedSatRadius <= 0 || parsedSatRadius > MAX_SAT_RADIUS) {
      setError(`Please enter a valid SAT range between 0 and ${MAX_SAT_RADIUS}.`)
      return
    }
    if (loading) {
      setError('The dataset is still loading. Please wait a moment.')
      return
    }
    if (records.length === 0) {
      setError('No dataset records are available to analyze.')
      return
    }

    setError('')
    setAnalysis(rankSchools(records, parsedGpa, parsedSat, parsedGpaRadius, parsedSatRadius))
  }

  return (
    <div className="page-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Scattergram</p>
          <h1>Admissions likelihood ranked by GPA + SAT</h1>
          <p className="hero-copy">
            Enter your GPA and SAT to compare each school in the dataset. Results are ranked from most likely to least likely, with foundation/reach/unlikely categories and low-sample warnings.
          </p>
        </div>
      </header>

      <main className="main-grid">
        <section className="controls-card">
          <div className="card-header">
            <div>
              <p className="eyebrow">Your profile</p>
              <h2>Input your scores</h2>
            </div>
          </div>

          <form className="form-grid" onSubmit={handleSubmit}>
            <label>
              GPA
              <input
                type="number"
                step="0.01"
                min="0"
                max="4"
                value={gpa}
                onChange={(event) => setGpa(event.target.value)}
                placeholder="3.90"
              />
            </label>

            <label>
              SAT score
              <input
                type="number"
                step="10"
                min="400"
                max="1600"
                value={sat}
                onChange={(event) => setSat(event.target.value)}
                placeholder="1550"
              />
            </label>

            <label>
              GPA range (±)
              <input
                type="number"
                step="0.01"
                min="0.01"
                max={MAX_GPA_RADIUS}
                value={gpaRadius}
                onChange={(event) => setGpaRadius(event.target.value)}
                placeholder="0.10"
              />
            </label>

            <label>
              SAT range (±)
              <input
                type="number"
                step="5"
                min="5"
                max={MAX_SAT_RADIUS}
                value={satRadius}
                onChange={(event) => setSatRadius(event.target.value)}
                placeholder="30"
              />
            </label>

            <div className="action-row">
              <button type="submit" className="primary-button" disabled={loading}>
                {loading ? 'Loading data…' : 'Analyze schools'}
              </button>
            </div>
          </form>

          <div className="hint-panel">
            <strong>How this works</strong>
            <p>
              The app compares your GPA/SAT to records from the scattergram dataset and displays the acceptance probability for each school within a nearby range. It also marks low-sample schools with a warning.
            </p>
          </div>

          <div className="dataset-summary">
            <div>
              <span>Dataset size</span>
              <strong>{loading ? 'Loading…' : records.length.toLocaleString()}</strong>
            </div>
            <div>
              <span>Schools</span>
              <strong>{loading ? '—' : new Set(records.map((record) => record.college)).size}</strong>
            </div>
          </div>

          <div className="filter-panel">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={hideLowSample}
                onChange={(event) => setHideLowSample(event.target.checked)}
              />
              Hide low sample schools
            </label>
          </div>

          {error && <div className="message error">{error}</div>}
          {loading && <div className="message info">Loading dataset...</div>}
        </section>

        <section className="results-card">
          <div className="card-header sticky">
            <div>
              <p className="eyebrow">Results</p>
              <h2>Ranked acceptance chances</h2>
            </div>
          </div>

          {!analysis && !loading && (
            <div className="empty-state">
              Enter your GPA and SAT, then click <strong>Analyze schools</strong> to see the ranking.
            </div>
          )}

          {analysis && (
            <>
              <div className="summary-grid">
                <div>
                  <span>Search range</span>
                  <strong>{analysis.info ? `±${analysis.info.gpaRadius.toFixed(2)} GPA, ±${analysis.info.satRadius.toFixed(0)} SAT` : '—'}</strong>
                </div>
                <div>
                  <span>Matching records</span>
                  <strong>{analysis.info.filteredCount.toLocaleString()}</strong>
                </div>
                <div>
                  <span>Categories</span>
                  <strong>Foundation / Reach / Unlikely</strong>
                </div>
              </div>

              {hideLowSample && analysis.ranked.some((item) => item.note) && (
                <div className="message info">
                  {analysis.ranked.filter((item) => item.note).length.toLocaleString()} low sample school(s) hidden from the list.
                </div>
              )}

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>School</th>
                      <th>Chance</th>
                      <th>Category</th>
                      <th>Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.ranked
                      .filter((item) => !hideLowSample || !item.note)
                      .map((item, index) => (
                        <tr key={item.college}>
                          <td>{index + 1}</td>
                          <td>{item.college}</td>
                          <td>{item.rate == null ? 'No data' : `${(item.rate * 100).toFixed(1)}% (${item.accepted}/${item.total})`}</td>
                          <td>
                            <span className={getBadgeClass(item.rate)}>{item.label}</span>
                          </td>
                          <td>{item.note}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  )
}

export default App
