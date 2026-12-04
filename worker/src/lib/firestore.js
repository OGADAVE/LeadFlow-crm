import { getGoogleAccessToken, getProjectId } from './googleAuth.js';

function baseUrl(env) {
  return `https://firestore.googleapis.com/v1/projects/${getProjectId(env)}/databases/(default)/documents`;
}

// Firestore REST API represents values as typed objects, e.g.
// { stringValue: "x" } or { integerValue: "5" }. These two helpers convert
// between that and plain JS objects so the rest of our code can just use
// normal objects.
function toFirestoreValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(toFirestoreValue) } };
  }
  if (typeof value === 'object') {
    return { mapValue: { fields: toFirestoreFields(value) } };
  }
  throw new Error(`Unsupported Firestore value type: ${typeof value}`);
}

function toFirestoreFields(obj) {
  const fields = {};
  for (const [key, value] of Object.entries(obj)) {
    fields[key] = toFirestoreValue(value);
  }
  return fields;
}

function fromFirestoreValue(value) {
  if ('nullValue' in value) return null;
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('timestampValue' in value) return new Date(value.timestampValue);
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(fromFirestoreValue);
  if ('mapValue' in value) return fromFirestoreFields(value.mapValue.fields || {});
  return null;
}

function fromFirestoreFields(fields) {
  const obj = {};
  for (const [key, value] of Object.entries(fields)) {
    obj[key] = fromFirestoreValue(value);
  }
  return obj;
}

/**
 * Updates only the given fields on an existing document, leaving everything
 * else untouched — unlike setDoc, which replaces the whole document.
 */
export async function patchDoc(env, path, data) {
  const token = await getGoogleAccessToken(env);
  const fieldMask = Object.keys(data).map((key) => `updateMask.fieldPaths=${encodeURIComponent(key)}`).join('&');
  const res = await fetch(`${baseUrl(env)}/${path}?${fieldMask}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ fields: toFirestoreFields(data) })
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore patchDoc failed for ${path}: ${res.status} ${text}`);
  }
  return res.json();
}

/**
 * Runs a collectionGroup query across ALL companies' sequenceEnrollments for
 * ones that are due to send (status == active, nextSendAt <= now). Returns
 * plain objects with companyId, enrollmentId, and the doc's fields — the
 * caller doesn't need to know anything about Firestore's REST document format.
 */
export async function getDueSequenceEnrollments(env, nowDate) {
  const token = await getGoogleAccessToken(env);
  const projectId = getProjectId(env);

  const structuredQuery = {
    from: [{ collectionId: 'sequenceEnrollments', allDescendants: true }],
    where: {
      compositeFilter: {
        op: 'AND',
        filters: [
          {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'active' }
            }
          },
          {
            fieldFilter: {
              field: { fieldPath: 'nextSendAt' },
              op: 'LESS_THAN_OR_EQUAL',
              value: { timestampValue: nowDate.toISOString() }
            }
          }
        ]
      }
    },
    orderBy: [{ field: { fieldPath: 'nextSendAt' }, direction: 'ASCENDING' }],
    limit: 200
  };

  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ structuredQuery })
    }
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore runQuery failed: ${res.status} ${text}`);
  }

  const results = await res.json();

  return results
    .filter((r) => r.document)
    .map((r) => {
      // r.document.name looks like:
      // projects/{proj}/databases/(default)/documents/companies/{companyId}/sequenceEnrollments/{enrollmentId}
      const parts = r.document.name.split('/');
      const companyId = parts[parts.indexOf('companies') + 1];
      const enrollmentId = parts[parts.length - 1];
      return {
        companyId,
        enrollmentId,
        ...fromFirestoreFields(r.document.fields || {})
      };
    });
}

/**
 * Runs a collectionGroup query across ALL companies' leads for ones with a
 * follow-up due (nextFollowUpDate <= now). Deliberately does NOT also filter
 * status in the query — Firestore only allows one field to have an
 * inequality filter per query, and status (excluding closed/lost) would be
 * a second one on top of the date range. The caller filters status after
 * fetching instead.
 */
export async function getDueFollowUps(env, nowDate) {
  const token = await getGoogleAccessToken(env);
  const projectId = getProjectId(env);

  const structuredQuery = {
    from: [{ collectionId: 'leads', allDescendants: true }],
    where: {
      fieldFilter: {
        field: { fieldPath: 'nextFollowUpDate' },
        op: 'LESS_THAN_OR_EQUAL',
        value: { timestampValue: nowDate.toISOString() }
      }
    },
    orderBy: [{ field: { fieldPath: 'nextFollowUpDate' }, direction: 'ASCENDING' }],
    limit: 500
  };

  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ structuredQuery })
    }
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore getDueFollowUps query failed: ${res.status} ${text}`);
  }

  const results = await res.json();

  return results
    .filter((r) => r.document)
    .map((r) => {
      const parts = r.document.name.split('/');
      const companyId = parts[parts.indexOf('companies') + 1];
      const leadId = parts[parts.length - 1];
      return {
        companyId,
        leadId,
        ...fromFirestoreFields(r.document.fields || {})
      };
    })
    .filter((lead) => lead.status !== 'closed' && lead.status !== 'lost');
}

/**
 * Lists documents in a specific subcollection (not a collectionGroup) — e.g.
 * the most recent timeline events for one particular lead. Uses Firestore's
 * default single-field indexes, which always exist for COLLECTION-scoped
 * queries, so this never needs a new entry in firestore.indexes.json.
 */
export async function listDocs(env, parentPath, collectionId, { orderByField, direction = 'DESCENDING', limitCount = 10 } = {}) {
  const token = await getGoogleAccessToken(env);
  const projectId = getProjectId(env);

  const structuredQuery = { from: [{ collectionId }], limit: limitCount };
  if (orderByField) {
    structuredQuery.orderBy = [{ field: { fieldPath: orderByField }, direction }];
  }

  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${parentPath}:runQuery`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ structuredQuery })
    }
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore listDocs failed for ${parentPath}/${collectionId}: ${res.status} ${text}`);
  }

  const results = await res.json();
  return results
    .filter((r) => r.document)
    .map((r) => {
      const parts = r.document.name.split('/');
      return { id: parts[parts.length - 1], ...fromFirestoreFields(r.document.fields || {}) };
    });
}

/**
 * Lists documents in a specific subcollection matching one or more equality
 * filters, e.g. queryDocs(env, 'companies/x/leads', 'leads', { filters: [
 * { field: 'source', value: 'facebook' }, { field: 'status', value: 'new' } ] }).
 * All filters are EQUAL and combined with AND — this only ever needs
 * equality filters (audience matching), so it never runs into Firestore's
 * one-inequality-field limit.
 */
export async function queryDocs(env, parentPath, collectionId, { filters = [], limitCount = 1000 } = {}) {
  const token = await getGoogleAccessToken(env);
  const projectId = getProjectId(env);

  const structuredQuery = { from: [{ collectionId }], limit: limitCount };
  if (filters.length === 1) {
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: filters[0].field },
        op: 'EQUAL',
        value: toFirestoreValue(filters[0].value)
      }
    };
  } else if (filters.length > 1) {
    structuredQuery.where = {
      compositeFilter: {
        op: 'AND',
        filters: filters.map((f) => ({
          fieldFilter: {
            field: { fieldPath: f.field },
            op: 'EQUAL',
            value: toFirestoreValue(f.value)
          }
        }))
      }
    };
  }

  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${parentPath}:runQuery`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ structuredQuery })
    }
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore queryDocs failed for ${parentPath}/${collectionId}: ${res.status} ${text}`);
  }

  const results = await res.json();
  return results
    .filter((r) => r.document)
    .map((r) => {
      const parts = r.document.name.split('/');
      return { id: parts[parts.length - 1], ...fromFirestoreFields(r.document.fields || {}) };
    });
}

/**
 * Finds scheduled campaigns across ALL companies whose send time has
 * arrived. status == 'scheduled' is an equality filter (unrestricted);
 * scheduledAt <= now is the query's one allowed inequality field — same
 * valid pattern as getDueSequenceEnrollments.
 */
export async function getDueCampaigns(env, nowDate) {
  const token = await getGoogleAccessToken(env);
  const projectId = getProjectId(env);

  const structuredQuery = {
    from: [{ collectionId: 'campaigns', allDescendants: true }],
    where: {
      compositeFilter: {
        op: 'AND',
        filters: [
          {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'scheduled' }
            }
          },
          {
            fieldFilter: {
              field: { fieldPath: 'scheduledAt' },
              op: 'LESS_THAN_OR_EQUAL',
              value: { timestampValue: nowDate.toISOString() }
            }
          }
        ]
      }
    },
    orderBy: [{ field: { fieldPath: 'scheduledAt' }, direction: 'ASCENDING' }],
    limit: 100
  };

  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ structuredQuery })
    }
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore getDueCampaigns query failed: ${res.status} ${text}`);
  }

  const results = await res.json();
  return results
    .filter((r) => r.document)
    .map((r) => {
      const parts = r.document.name.split('/');
      const companyId = parts[parts.indexOf('companies') + 1];
      const campaignId = parts[parts.length - 1];
      return { companyId, campaignId, ...fromFirestoreFields(r.document.fields || {}) };
    });
}

/**
 * Fetches every document across every company for a given collection group,
 * no filter — used by jobs that need a full picture (e.g. recomputing
 * consultant metrics from every lead in every company).
 *
 * Single query, capped at 5000 docs. Firestore's runQuery endpoint doesn't
 * return a page token the way list-style REST calls do — real pagination
 * would need a cursor built from the last document's field values
 * (startAt), which adds real complexity for a query this app doesn't need
 * yet. 5000 is far beyond this app's current lead/consultant volume; if
 * that ever changes, this is the function to revisit before it silently
 * starts truncating results.
 */
export async function getAllDocsCollectionGroup(env, collectionId) {
  const token = await getGoogleAccessToken(env);
  const projectId = getProjectId(env);

  const structuredQuery = {
    from: [{ collectionId, allDescendants: true }],
    limit: 5000
  };

  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ structuredQuery })
    }
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore getAllDocsCollectionGroup failed for ${collectionId}: ${res.status} ${text}`);
  }

  const batch = await res.json();
  return batch
    .filter((r) => r.document)
    .map((r) => {
      const parts = r.document.name.split('/');
      const companyId = parts[parts.indexOf('companies') + 1];
      const id = parts[parts.length - 1];
      return { companyId, id, ...fromFirestoreFields(r.document.fields || {}) };
    });
}

/**
 * Every company's googleSheetsConfig that is connected with syncing on. Queries
 * the 'integrations' collection group; the EQUAL filters naturally exclude each
 * company's googleSheetsSecrets doc (it has neither field).
 */
export async function getConnectedGoogleSheetsConfigs(env) {
  const token = await getGoogleAccessToken(env);
  const structuredQuery = {
    from: [{ collectionId: 'integrations', allDescendants: true }],
    where: { compositeFilter: { op: 'AND', filters: [
      { fieldFilter: { field: { fieldPath: 'connected' }, op: 'EQUAL', value: { booleanValue: true } } },
      { fieldFilter: { field: { fieldPath: 'syncEnabled' }, op: 'EQUAL', value: { booleanValue: true } } }
    ] } },
    limit: 500
  };
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${getProjectId(env)}/databases/(default)/documents:runQuery`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery })
    }
  );
  if (!res.ok) throw new Error(`Firestore getConnectedGoogleSheetsConfigs failed: ${res.status} ${await res.text()}`);
  return (await res.json())
    .filter((r) => r.document)
    .map((r) => {
      const parts = r.document.name.split('/');
      return { companyId: parts[parts.indexOf('companies') + 1], ...fromFirestoreFields(r.document.fields || {}) };
    });
}

/**
 * Creates (or overwrites) a document at an exact path, e.g.
 * setDoc(env, 'userProfiles/abc123', { companyId: 'x', role: 'admin' })
 */
export async function setDoc(env, path, data) {
  const token = await getGoogleAccessToken(env);
  const res = await fetch(`${baseUrl(env)}/${path}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ fields: toFirestoreFields(data) })
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore setDoc failed for ${path}: ${res.status} ${text}`);
  }
  return res.json();
}

/**
 * Reads a document at an exact path. Returns null if it doesn't exist.
 */
export async function getDoc(env, path) {
  const token = await getGoogleAccessToken(env);
  const res = await fetch(`${baseUrl(env)}/${path}`, {
    headers: { Authorization: `Bearer ${token}` }
  });

  if (res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore getDoc failed for ${path}: ${res.status} ${text}`);
  }

  const doc = await res.json();
  return fromFirestoreFields(doc.fields || {});
}

/**
 * Adds a new document with an auto-generated ID under a collection path,
 * e.g. addDoc(env, 'companies/xyz/leads', { fullName: '...' })
 */
export async function addDoc(env, collectionPath, data) {
  const token = await getGoogleAccessToken(env);
  const res = await fetch(`${baseUrl(env)}/${collectionPath}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ fields: toFirestoreFields(data) })
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Firestore addDoc failed for ${collectionPath}: ${res.status} ${text}`);
  }
  return res.json();
}
