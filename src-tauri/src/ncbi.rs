// src-tauri/src/ncbi.rs
// Confined NCBI E-utilities transport for the AI online-sources feature.
//
// One host (eutils.ncbi.nlm.nih.gov), one base path (/entrez/eutils/) and
// three fixed endpoint scripts (esearch, esummary, efetch). Every URL is
// built from those constants plus fixed query keys; a caller value only ever
// becomes a percent-encoded query value. Redirects are not followed, so a
// response can never move the request to another host.
//
// v1 sends no API key. Requests are spaced by a local rate gate and answered
// from a small in-memory cache (32 entries, 10 minute TTL); there is no disk
// cache. A cache hit does not consume the rate gate. The body cap is applied
// while streaming: a larger answer is returned truncated, never buffered
// whole.
//
// Errors are codes only (never a URL or a body):
// ncbi_offline, ncbi_timeout, ncbi_rate_limited, ncbi_http_400, ncbi_http_429,
// ncbi_http_5xx, ncbi_invalid_id, ncbi_too_large, ncbi_disabled.
// ncbi_invalid_id covers every rejected caller input (bad PMID/PMCID, empty
// term, too many ids). ncbi_rate_limited and ncbi_too_large are reserved
// vocabulary for v1: the local gate waits instead of failing, and an
// oversized body is truncated instead of rejected.
//
// MINGMING_NCBI_DISABLED=1 makes the command answer ncbi_disabled without
// touching the network.

use lru::LruCache;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use std::num::NonZeroUsize;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{command, State};
use tokio::sync::Mutex as AsyncMutex;

/// The only host and base path this module ever contacts.
const NCBI_BASE_URL: &str = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/";
const NCBI_BASE_PATH: &str = "/entrez/eutils/";
/// E-utilities asks every client to identify itself.
const NCBI_TOOL: &str = "mingming";
const NCBI_EMAIL: &str = "gulrungkhan@mingming.app";
const REPO_URL: &str = "https://github.com/Grung-khan/MingMing";

const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(15);
/// No API key in v1: the documented ceiling is three requests per second.
const RATE_SPACING: Duration = Duration::from_millis(350);
const CACHE_CAPACITY: usize = 32;
const CACHE_TTL: Duration = Duration::from_secs(10 * 60);
/// A body larger than this is cut off while streaming.
const MAX_BODY_BYTES: usize = 2 * 1024 * 1024;
const MAX_TERM_CHARS: usize = 400;
const MAX_IDS: usize = 10;
const MAX_RETMAX: u8 = 20;

const ERR_OFFLINE: &str = "ncbi_offline";
const ERR_TIMEOUT: &str = "ncbi_timeout";
const ERR_HTTP_400: &str = "ncbi_http_400";
const ERR_HTTP_429: &str = "ncbi_http_429";
const ERR_HTTP_5XX: &str = "ncbi_http_5xx";
const ERR_INVALID_ID: &str = "ncbi_invalid_id";
const ERR_DISABLED: &str = "ncbi_disabled";
/// Reserved: v1 truncates an oversized body instead of rejecting it.
#[allow(dead_code)]
const ERR_TOO_LARGE: &str = "ncbi_too_large";
/// Reserved: the local gate waits instead of failing, and an HTTP 429 is
/// reported as `ncbi_http_429`.
#[allow(dead_code)]
const ERR_RATE_LIMITED: &str = "ncbi_rate_limited";

/// Ops accepted from the renderer, tagged by `op`:
/// `{ op: "pubmed_search", term, retmax }` and so on.
#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum NcbiRequest {
    /// esearch db=pubmed, then esummary db=pubmed for the matching ids.
    /// The returned body is the esummary JSON, or the esearch JSON when the
    /// search matched nothing.
    PubmedSearch { term: String, retmax: u8 },
    /// esummary db=pubmed for 1..=10 PMIDs.
    PubmedSummary { ids: Vec<String> },
    /// efetch db=pubmed, abstract text.
    PubmedAbstract { id: String },
    /// esearch db=pmc.
    PmcSearch { term: String, retmax: u8 },
    /// efetch db=pmc, JATS XML full text.
    PmcFulltext { pmcid: String },
}

/// One upstream answer, before the renderer-facing flags are added.
#[derive(Debug, Clone)]
struct Wire {
    status: u16,
    body: String,
    truncated: bool,
}

/// What the renderer receives. `body` is upstream text (JSON for
/// esearch/esummary, plain text or JATS XML for efetch).
#[derive(Debug, Clone, Serialize)]
pub struct NcbiResponse {
    pub status: u16,
    pub body: String,
    pub truncated: bool,
    pub cached: bool,
}

struct CacheEntry {
    at: Instant,
    wire: Wire,
}

/// App-wide NCBI transport state: one HTTP client, one rate gate, one RAM
/// cache. Registered with `.manage(NcbiState::new())`.
pub struct NcbiState {
    /// `None` when the HTTP client could not be built; every request then
    /// answers `ncbi_offline` instead of panicking.
    client: Option<reqwest::Client>,
    /// Serialises outbound requests so consecutive calls stay 350 ms apart.
    gate: AsyncMutex<Instant>,
    /// RAM only, keyed by the normalized request. Never written to disk.
    cache: Mutex<LruCache<String, CacheEntry>>,
    /// Kill switch (`MINGMING_NCBI_DISABLED`); no request leaves when set.
    disabled: bool,
}

/// The three fixed E-utilities scripts. Nothing else can name an endpoint.
#[derive(Clone, Copy)]
enum Eutils {
    Search,
    Summary,
    Fetch,
}

impl Eutils {
    fn script(self) -> &'static str {
        match self {
            Eutils::Search => "esearch.fcgi",
            Eutils::Summary => "esummary.fcgi",
            Eutils::Fetch => "efetch.fcgi",
        }
    }
}

/// The two databases this feature may query.
#[derive(Clone, Copy)]
enum Db {
    Pubmed,
    Pmc,
}

impl Db {
    fn name(self) -> &'static str {
        match self {
            Db::Pubmed => "pubmed",
            Db::Pmc => "pmc",
        }
    }
}

/// Scheme, host and path are fixed; `set_path` only appends a script from
/// `Eutils`, never a caller value.
fn endpoint(eutils: Eutils) -> Url {
    let mut url = Url::parse(NCBI_BASE_URL).expect("fixed NCBI base URL");
    url.set_path(&format!("{NCBI_BASE_PATH}{}", eutils.script()));
    url
}

/// The fixed identity parameters every request carries.
fn identify(url: &mut Url) {
    url.query_pairs_mut()
        .append_pair("tool", NCBI_TOOL)
        .append_pair("email", NCBI_EMAIL);
}

fn esearch_url(db: Db, term: &str, retmax: u8) -> Url {
    let mut url = endpoint(Eutils::Search);
    url.query_pairs_mut()
        .append_pair("db", db.name())
        .append_pair("term", term)
        .append_pair("retmax", &retmax.to_string())
        .append_pair("retmode", "json")
        .append_pair("sort", "relevance");
    identify(&mut url);
    url
}

fn esummary_url(db: Db, ids: &[String]) -> Url {
    let mut url = endpoint(Eutils::Summary);
    url.query_pairs_mut()
        .append_pair("db", db.name())
        .append_pair("id", &ids.join(","))
        .append_pair("retmode", "json");
    identify(&mut url);
    url
}

fn efetch_url(db: Db, id: &str, rettype: Option<&'static str>, retmode: &'static str) -> Url {
    let mut url = endpoint(Eutils::Fetch);
    {
        let mut query = url.query_pairs_mut();
        query.append_pair("db", db.name()).append_pair("id", id);
        if let Some(rettype) = rettype {
            query.append_pair("rettype", rettype);
        }
        query.append_pair("retmode", retmode);
    }
    identify(&mut url);
    url
}

/// Strip control characters, trim, and cap at 400 characters.
fn validated_term(raw: &str) -> Result<String, String> {
    let cleaned: String = raw.chars().filter(|c| !c.is_control()).collect();
    let capped: String = cleaned.trim().chars().take(MAX_TERM_CHARS).collect();
    let term = capped.trim();
    if term.is_empty() {
        return Err(ERR_INVALID_ID.to_string());
    }
    Ok(term.to_string())
}

fn is_pmid(value: &str) -> bool {
    (1..=9).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_digit())
}

fn is_pmcid(value: &str) -> bool {
    value
        .strip_prefix("PMC")
        .map(|digits| (1..=9).contains(&digits.len()) && digits.bytes().all(|b| b.is_ascii_digit()))
        .unwrap_or(false)
}

fn validated_pmid(raw: &str) -> Result<String, String> {
    let id = raw.trim();
    if is_pmid(id) {
        Ok(id.to_string())
    } else {
        Err(ERR_INVALID_ID.to_string())
    }
}

fn validated_pmcid(raw: &str) -> Result<String, String> {
    let id = raw.trim();
    if is_pmcid(id) {
        Ok(id.to_string())
    } else {
        Err(ERR_INVALID_ID.to_string())
    }
}

fn validated_ids(raw: &[String]) -> Result<Vec<String>, String> {
    if raw.is_empty() || raw.len() > MAX_IDS {
        return Err(ERR_INVALID_ID.to_string());
    }
    raw.iter().map(|id| validated_pmid(id)).collect()
}

fn clamp_retmax(retmax: u8) -> u8 {
    retmax.clamp(1, MAX_RETMAX)
}

/// The first URL of an op. `pubmed_search` follows it with an esummary URL
/// built from the ids in the esearch answer.
fn url_for(req: &NcbiRequest) -> Result<Url, String> {
    match req {
        NcbiRequest::PubmedSearch { term, retmax } => Ok(esearch_url(
            Db::Pubmed,
            &validated_term(term)?,
            clamp_retmax(*retmax),
        )),
        NcbiRequest::PubmedSummary { ids } => Ok(esummary_url(Db::Pubmed, &validated_ids(ids)?)),
        NcbiRequest::PubmedAbstract { id } => Ok(efetch_url(
            Db::Pubmed,
            &validated_pmid(id)?,
            Some("abstract"),
            "text",
        )),
        NcbiRequest::PmcSearch { term, retmax } => Ok(esearch_url(
            Db::Pmc,
            &validated_term(term)?,
            clamp_retmax(*retmax),
        )),
        NcbiRequest::PmcFulltext { pmcid } => {
            Ok(efetch_url(Db::Pmc, &validated_pmcid(pmcid)?, None, "xml"))
        }
    }
}

/// Stable RAM-cache key for a normalized request: same input, same key.
fn cache_key(req: &NcbiRequest) -> Result<String, String> {
    Ok(match req {
        NcbiRequest::PubmedSearch { term, retmax } => {
            format!(
                "pubmed_search|{}|{}",
                validated_term(term)?,
                clamp_retmax(*retmax)
            )
        }
        NcbiRequest::PubmedSummary { ids } => {
            format!("pubmed_summary|{}", validated_ids(ids)?.join(","))
        }
        NcbiRequest::PubmedAbstract { id } => {
            format!("pubmed_abstract|{}", validated_pmid(id)?)
        }
        NcbiRequest::PmcSearch { term, retmax } => {
            format!(
                "pmc_search|{}|{}",
                validated_term(term)?,
                clamp_retmax(*retmax)
            )
        }
        NcbiRequest::PmcFulltext { pmcid } => {
            format!("pmc_fulltext|{}", validated_pmcid(pmcid)?)
        }
    })
}

/// The ids from an esearch JSON answer; anything unexpected yields none.
fn esearch_id_list(body: &str) -> Vec<String> {
    let parsed: serde_json::Value = match serde_json::from_str(body) {
        Ok(value) => value,
        Err(_) => return Vec::new(),
    };
    parsed
        .get("esearchresult")
        .and_then(|result| result.get("idlist"))
        .and_then(|list| list.as_array())
        .map(|ids| {
            ids.iter()
                .filter_map(|id| id.as_str())
                .filter(|id| is_pmid(id))
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

/// Map a non-success HTTP status onto the fixed error vocabulary. Any other
/// non-success status (including a redirect, which is never followed) is
/// reported as `ncbi_http_400`.
fn status_error(status: u16) -> &'static str {
    match status {
        429 => ERR_HTTP_429,
        500..=599 => ERR_HTTP_5XX,
        _ => ERR_HTTP_400,
    }
}

fn request_error(error: &reqwest::Error) -> &'static str {
    if error.is_timeout() {
        ERR_TIMEOUT
    } else {
        ERR_OFFLINE
    }
}

/// Append as much of `chunk` as fits under `cap`. Returns true when the
/// chunk did not fit whole, i.e. the body is truncated.
fn append_capped(buf: &mut Vec<u8>, chunk: &[u8], cap: usize) -> bool {
    let room = cap.saturating_sub(buf.len());
    if chunk.len() > room {
        buf.extend_from_slice(&chunk[..room]);
        true
    } else {
        buf.extend_from_slice(chunk);
        false
    }
}

impl Default for NcbiState {
    fn default() -> Self {
        Self::new()
    }
}

/// The Mozilla root bundle, as full X.509 certificates reqwest can verify
/// against.
fn root_certificates() -> Vec<reqwest::Certificate> {
    webpki_root_certs::TLS_SERVER_ROOT_CERTS
        .iter()
        .filter_map(|cert| reqwest::Certificate::from_der(cert.as_ref()).ok())
        .collect()
}

/// Build the one HTTP client. Verification uses only the bundled Mozilla
/// roots (`tls_certs_only`), never the platform verifier: on Android that
/// verifier needs a Kotlin component and `rustls_platform_verifier::android::
/// init_with_env`, and panics when it is uninitialized. A failure here is not
/// fatal; the state answers `ncbi_offline` instead.
fn build_client() -> Option<reqwest::Client> {
    reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(REQUEST_TIMEOUT)
        // Host confinement: a redirect must never reach another host.
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(format!(
            "MingMing/{} (+{REPO_URL})",
            env!("CARGO_PKG_VERSION")
        ))
        .tls_certs_only(root_certificates())
        .build()
        .ok()
}

impl NcbiState {
    pub fn new() -> Self {
        // rustls needs one process-wide crypto provider. Tauri's own rustls
        // path installs `ring`, so use the same provider here and keep the
        // whole app on one TLS stack. Installing twice is harmless. The ring
        // provider is deprecated only for lacking post-quantum algorithms;
        // it is still the provider this app's TLS stack uses.
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
        let client = build_client();
        let start = Instant::now()
            .checked_sub(RATE_SPACING)
            .unwrap_or_else(Instant::now);
        let disabled = matches!(
            std::env::var("MINGMING_NCBI_DISABLED").as_deref(),
            Ok("1") | Ok("true")
        );
        Self {
            client,
            gate: AsyncMutex::new(start),
            cache: Mutex::new(LruCache::new(
                NonZeroUsize::new(CACHE_CAPACITY).expect("non-zero cache capacity"),
            )),
            disabled,
        }
    }

    /// Wait until at least `RATE_SPACING` has passed since the last request.
    /// The lock is held across the wait, so concurrent callers queue up.
    async fn wait_for_gate(&self) {
        let mut last = self.gate.lock().await;
        let elapsed = last.elapsed();
        if elapsed < RATE_SPACING {
            tokio::time::sleep(RATE_SPACING - elapsed).await;
        }
        *last = Instant::now();
    }

    fn cache_get(&self, key: &str) -> Option<Wire> {
        let mut cache = self
            .cache
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let fresh = cache
            .peek(key)
            .map(|entry| entry.at.elapsed() < CACHE_TTL)
            .unwrap_or(false);
        if fresh {
            cache.get(key).map(|entry| entry.wire.clone())
        } else {
            cache.pop(key);
            None
        }
    }

    fn cache_put(&self, key: String, wire: Wire) {
        let mut cache = self
            .cache
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        cache.put(
            key,
            CacheEntry {
                at: Instant::now(),
                wire,
            },
        );
    }

    async fn http_get(&self, url: Url) -> Result<Wire, String> {
        // No client (its build failed) means no request can ever leave; this is
        // a coded error, not a panic. The rate gate is not consumed.
        let client = self.client.as_ref().ok_or_else(|| ERR_OFFLINE.to_string())?;
        self.wait_for_gate().await;
        let mut response = client
            .get(url)
            .send()
            .await
            .map_err(|error| request_error(&error).to_string())?;
        let status = response.status().as_u16();
        if !(200..=299).contains(&status) {
            // The body is dropped unread: it never reaches an error string.
            return Err(status_error(status).to_string());
        }

        let mut buf: Vec<u8> = Vec::new();
        let mut truncated = false;
        loop {
            match response.chunk().await {
                Ok(Some(chunk)) => {
                    if append_capped(&mut buf, &chunk, MAX_BODY_BYTES) {
                        truncated = true;
                        break;
                    }
                }
                Ok(None) => break,
                Err(error) => return Err(request_error(&error).to_string()),
            }
        }
        Ok(Wire {
            status,
            body: String::from_utf8_lossy(&buf).into_owned(),
            truncated,
        })
    }

    async fn fetch(&self, req: &NcbiRequest) -> Result<Wire, String> {
        let first = self.http_get(url_for(req)?).await?;
        if matches!(req, NcbiRequest::PubmedSearch { .. }) {
            let ids = esearch_id_list(&first.body);
            if !ids.is_empty() {
                return self.http_get(esummary_url(Db::Pubmed, &ids)).await;
            }
        }
        Ok(first)
    }

    /// One confined request, answered from RAM when possible. A cache hit
    /// does not touch the rate gate.
    pub async fn request(&self, req: NcbiRequest) -> Result<NcbiResponse, String> {
        if self.disabled {
            return Err(ERR_DISABLED.to_string());
        }
        let key = cache_key(&req)?;
        if let Some(wire) = self.cache_get(&key) {
            return Ok(NcbiResponse {
                status: wire.status,
                body: wire.body,
                truncated: wire.truncated,
                cached: true,
            });
        }
        let wire = self.fetch(&req).await?;
        let response = NcbiResponse {
            status: wire.status,
            body: wire.body.clone(),
            truncated: wire.truncated,
            cached: false,
        };
        self.cache_put(key, wire);
        Ok(response)
    }
}

/// Transport for one NCBI E-utilities request. JS sends
/// `invoke("ncbi_request", { req: { op: "pubmed_search", term, retmax } })`.
#[command]
pub async fn ncbi_request(
    state: State<'_, NcbiState>,
    req: NcbiRequest,
) -> Result<NcbiResponse, String> {
    state.request(req).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn query(url: &Url, key: &str) -> Option<String> {
        url.query_pairs()
            .find(|(name, _)| name == key)
            .map(|(_, value)| value.into_owned())
    }

    fn pmc_search(term: &str, retmax: u8) -> NcbiRequest {
        NcbiRequest::PmcSearch {
            term: term.to_string(),
            retmax,
        }
    }

    #[test]
    fn esearch_is_confined_to_the_fixed_host_and_path() {
        let url = url_for(&NcbiRequest::PubmedSearch {
            term: "heart failure".into(),
            retmax: 5,
        })
        .unwrap();
        assert_eq!(url.scheme(), "https");
        assert_eq!(url.host_str(), Some("eutils.ncbi.nlm.nih.gov"));
        assert_eq!(url.port(), None);
        assert_eq!(url.path(), "/entrez/eutils/esearch.fcgi");
        assert!(url.username().is_empty());
        assert!(url.password().is_none());
        assert_eq!(query(&url, "db").as_deref(), Some("pubmed"));
        assert_eq!(query(&url, "term").as_deref(), Some("heart failure"));
        assert_eq!(query(&url, "retmax").as_deref(), Some("5"));
        assert_eq!(query(&url, "retmode").as_deref(), Some("json"));
        assert_eq!(query(&url, "sort").as_deref(), Some("relevance"));
        assert_eq!(query(&url, "tool").as_deref(), Some("mingming"));
        assert_eq!(query(&url, "email").as_deref(), Some(NCBI_EMAIL));
    }

    #[test]
    fn every_op_builds_the_expected_endpoint() {
        let cases = [
            (
                NcbiRequest::PubmedSearch {
                    term: "heart".into(),
                    retmax: 3,
                },
                "esearch.fcgi",
                "pubmed",
            ),
            (
                NcbiRequest::PubmedSummary {
                    ids: vec!["1".into(), "2".into()],
                },
                "esummary.fcgi",
                "pubmed",
            ),
            (
                NcbiRequest::PubmedAbstract { id: "123".into() },
                "efetch.fcgi",
                "pubmed",
            ),
            (pmc_search("heart", 3), "esearch.fcgi", "pmc"),
            (
                NcbiRequest::PmcFulltext {
                    pmcid: "PMC42".into(),
                },
                "efetch.fcgi",
                "pmc",
            ),
        ];
        for (req, script, db) in cases {
            let url = url_for(&req).unwrap();
            assert_eq!(url.host_str(), Some("eutils.ncbi.nlm.nih.gov"));
            assert_eq!(url.path(), format!("/entrez/eutils/{script}"));
            assert_eq!(query(&url, "db").as_deref(), Some(db));
            assert_eq!(query(&url, "tool").as_deref(), Some("mingming"));
            assert_eq!(query(&url, "email").as_deref(), Some(NCBI_EMAIL));
        }
    }

    #[test]
    fn efetch_carries_the_fixed_rettype_and_retmode() {
        let url = url_for(&NcbiRequest::PubmedAbstract { id: "123".into() }).unwrap();
        assert_eq!(query(&url, "id").as_deref(), Some("123"));
        assert_eq!(query(&url, "rettype").as_deref(), Some("abstract"));
        assert_eq!(query(&url, "retmode").as_deref(), Some("text"));

        let url = url_for(&NcbiRequest::PmcFulltext {
            pmcid: "PMC42".into(),
        })
        .unwrap();
        assert_eq!(query(&url, "id").as_deref(), Some("PMC42"));
        assert_eq!(query(&url, "rettype"), None);
        assert_eq!(query(&url, "retmode").as_deref(), Some("xml"));
    }

    #[test]
    fn esummary_joins_the_ids() {
        let url = url_for(&NcbiRequest::PubmedSummary {
            ids: vec!["11".into(), "22".into(), "33".into()],
        })
        .unwrap();
        assert_eq!(query(&url, "id").as_deref(), Some("11,22,33"));
        assert_eq!(query(&url, "retmode").as_deref(), Some("json"));
        assert_eq!(query(&url, "sort"), None, "only searches sort");
    }

    #[test]
    fn caller_text_only_reaches_the_term_value() {
        let term = "heart&evil=1/../x";
        let url = url_for(&NcbiRequest::PubmedSearch {
            term: term.into(),
            retmax: 1,
        })
        .unwrap();
        assert_eq!(url.host_str(), Some("eutils.ncbi.nlm.nih.gov"));
        assert_eq!(url.path(), "/entrez/eutils/esearch.fcgi");
        assert_eq!(query(&url, "term").as_deref(), Some(term));
        assert_eq!(
            url.query_pairs().filter(|(key, _)| key == "evil").count(),
            0,
            "caller text must not become a query key"
        );
        for key in ["db", "retmax", "retmode", "sort", "tool", "email"] {
            assert_eq!(
                url.query_pairs().filter(|(name, _)| name == key).count(),
                1,
                "{key}"
            );
        }
    }

    #[test]
    fn pmids_must_be_one_to_nine_digits() {
        for good in ["1", "123456789", " 42 "] {
            assert!(validated_pmid(good).is_ok(), "{good:?}");
        }
        for bad in ["", "abc", "1234567890", "12 3", "-1", "PMC1", "1.0"] {
            assert_eq!(validated_pmid(bad).unwrap_err(), ERR_INVALID_ID, "{bad:?}");
        }
    }

    #[test]
    fn pmcids_must_be_pmc_and_one_to_nine_digits() {
        for good in ["PMC1", "PMC123456789", " PMC42 "] {
            assert!(validated_pmcid(good).is_ok(), "{good:?}");
        }
        for bad in [
            "",
            "PMC",
            "123",
            "PMC1234567890",
            "PMC12a",
            "pmc12",
            "PMC 1",
        ] {
            assert_eq!(validated_pmcid(bad).unwrap_err(), ERR_INVALID_ID, "{bad:?}");
        }
    }

    #[test]
    fn at_most_ten_ids_are_accepted() {
        let ten: Vec<String> = (1..=10).map(|i| i.to_string()).collect();
        assert_eq!(validated_ids(&ten).unwrap().len(), 10);
        let eleven: Vec<String> = (1..=11).map(|i| i.to_string()).collect();
        assert_eq!(validated_ids(&eleven).unwrap_err(), ERR_INVALID_ID);
        assert_eq!(validated_ids(&[]).unwrap_err(), ERR_INVALID_ID);
        assert_eq!(
            validated_ids(&["1".to_string(), "x".to_string()]).unwrap_err(),
            ERR_INVALID_ID
        );
    }

    #[test]
    fn term_control_chars_are_stripped_and_the_length_is_capped() {
        assert_eq!(
            validated_term("  heart\u{0}\n failure  ").unwrap(),
            "heart failure"
        );
        assert_eq!(
            validated_term(&"a".repeat(500)).unwrap().chars().count(),
            400
        );
        assert_eq!(
            validated_term(&format!("{}   ", "b".repeat(400)))
                .unwrap()
                .chars()
                .count(),
            400
        );
        assert_eq!(validated_term(" \n\t ").unwrap_err(), ERR_INVALID_ID);
    }

    #[test]
    fn retmax_is_clamped_to_one_through_twenty() {
        assert_eq!(clamp_retmax(0), 1);
        assert_eq!(clamp_retmax(1), 1);
        assert_eq!(clamp_retmax(20), 20);
        assert_eq!(clamp_retmax(21), 20);
        assert_eq!(clamp_retmax(255), 20);
        let url = url_for(&pmc_search("x", 200)).unwrap();
        assert_eq!(query(&url, "retmax").as_deref(), Some("20"));
    }

    #[test]
    fn cache_keys_are_stable_and_distinguish_requests() {
        let a = NcbiRequest::PubmedSearch {
            term: " heart ".into(),
            retmax: 5,
        };
        let b = NcbiRequest::PubmedSearch {
            term: "heart".into(),
            retmax: 5,
        };
        assert_eq!(cache_key(&a).unwrap(), cache_key(&b).unwrap());
        assert!(cache_key(&a).unwrap().starts_with("pubmed_search|"));
        let c = NcbiRequest::PubmedSearch {
            term: "heart".into(),
            retmax: 6,
        };
        assert_ne!(cache_key(&a).unwrap(), cache_key(&c).unwrap());

        let ids = NcbiRequest::PubmedSummary {
            ids: vec!["1".into(), "2".into()],
        };
        let ids_again = NcbiRequest::PubmedSummary {
            ids: vec!["1".into(), "2".into()],
        };
        let ids_reordered = NcbiRequest::PubmedSummary {
            ids: vec!["2".into(), "1".into()],
        };
        assert_eq!(cache_key(&ids).unwrap(), cache_key(&ids_again).unwrap());
        assert_ne!(cache_key(&ids).unwrap(), cache_key(&ids_reordered).unwrap());

        let invalid = NcbiRequest::PubmedAbstract { id: "x".into() };
        assert_eq!(cache_key(&invalid).unwrap_err(), ERR_INVALID_ID);
    }

    #[test]
    fn append_capped_stops_at_the_cap() {
        let mut buf = Vec::new();
        assert!(!append_capped(&mut buf, b"abc", 5));
        assert_eq!(buf, b"abc");
        assert!(!append_capped(&mut buf, b"de", 5));
        assert_eq!(buf, b"abcde");
        assert!(append_capped(&mut buf, b"f", 5));
        assert_eq!(buf, b"abcde");
        assert!(append_capped(&mut buf, b"gh", 5));
        assert_eq!(buf, b"abcde");

        let mut buf = Vec::new();
        assert!(append_capped(&mut buf, b"abcdef", 5));
        assert_eq!(buf, b"abcde");
    }

    #[test]
    fn non_success_statuses_map_to_the_fixed_error_vocabulary() {
        assert_eq!(status_error(400), ERR_HTTP_400);
        assert_eq!(status_error(403), ERR_HTTP_400);
        assert_eq!(status_error(429), ERR_HTTP_429);
        assert_eq!(status_error(500), ERR_HTTP_5XX);
        assert_eq!(status_error(503), ERR_HTTP_5XX);
        assert_eq!(status_error(302), ERR_HTTP_400);
    }

    #[test]
    fn esearch_ids_are_read_from_the_json_envelope() {
        assert_eq!(
            esearch_id_list(r#"{"esearchresult":{"idlist":["123","456"]}}"#),
            vec!["123".to_string(), "456".to_string()]
        );
        assert!(esearch_id_list("not json").is_empty());
        assert!(esearch_id_list(r#"{"esearchresult":{"idlist":[]}}"#).is_empty());
        assert!(esearch_id_list(r#"{"esearchresult":{"idlist":["12x"]}}"#).is_empty());
        assert!(esearch_id_list(r#"{"other":true}"#).is_empty());
    }

    #[test]
    fn requests_deserialize_from_the_js_shape() {
        let req: NcbiRequest =
            serde_json::from_str(r#"{"op":"pubmed_search","term":"heart","retmax":5}"#).unwrap();
        match req {
            NcbiRequest::PubmedSearch { term, retmax } => {
                assert_eq!(term, "heart");
                assert_eq!(retmax, 5);
            }
            other => panic!("unexpected {other:?}"),
        }
        let req: NcbiRequest =
            serde_json::from_str(r#"{"op":"pmc_fulltext","pmcid":"PMC42"}"#).unwrap();
        assert!(matches!(req, NcbiRequest::PmcFulltext { .. }));
        assert!(serde_json::from_str::<NcbiRequest>(r#"{"op":"nope"}"#).is_err());
    }

    #[tokio::test]
    async fn disabled_state_refuses_before_network() {
        let mut state = NcbiState::new();
        state.disabled = true;
        let err = state
            .request(NcbiRequest::PubmedAbstract { id: "123".into() })
            .await
            .unwrap_err();
        assert_eq!(err, ERR_DISABLED);
    }

    #[tokio::test]
    async fn cache_hits_do_not_consume_the_rate_gate() {
        let state = NcbiState::new();
        let req = NcbiRequest::PubmedAbstract { id: "123".into() };
        let key = cache_key(&req).unwrap();
        state.cache_put(
            key,
            Wire {
                status: 200,
                body: "abstract".into(),
                truncated: false,
            },
        );
        let gate_before = *state.gate.lock().await;
        let out = state.request(req).await.unwrap();
        assert!(out.cached);
        assert_eq!(out.status, 200);
        assert_eq!(out.body, "abstract");
        let gate_after = *state.gate.lock().await;
        assert_eq!(gate_before, gate_after);
    }

    #[tokio::test]
    async fn expired_cache_entries_are_dropped() {
        let state = NcbiState::new();
        let key = "pubmed_abstract|1".to_string();
        state.cache_put(
            key.clone(),
            Wire {
                status: 200,
                body: "old".into(),
                truncated: false,
            },
        );
        {
            let mut cache = state.cache.lock().unwrap();
            cache.get_mut(&key).unwrap().at = Instant::now() - CACHE_TTL - Duration::from_secs(1);
        }
        assert!(state.cache_get(&key).is_none());
        assert!(state.cache.lock().unwrap().peek(&key).is_none());
    }

    #[test]
    fn the_client_is_built_from_the_bundled_mozilla_roots() {
        let state = NcbiState::new();
        assert!(state.client.is_some(), "client builds from the bundled roots");
        assert!(
            webpki_root_certs::TLS_SERVER_ROOT_CERTS.len() > 100,
            "the Mozilla bundle is populated"
        );
        assert_eq!(
            root_certificates().len(),
            webpki_root_certs::TLS_SERVER_ROOT_CERTS.len(),
            "every bundled root converts to a reqwest certificate"
        );
    }

    #[test]
    fn the_cache_holds_32_entries() {
        let state = NcbiState::new();
        for i in 0..CACHE_CAPACITY + 1 {
            state.cache_put(
                format!("k{i}"),
                Wire {
                    status: 200,
                    body: String::new(),
                    truncated: false,
                },
            );
        }
        let cache = state.cache.lock().unwrap();
        assert_eq!(cache.len(), CACHE_CAPACITY);
        assert!(cache.peek("k0").is_none());
        assert!(cache.peek(&format!("k{CACHE_CAPACITY}")).is_some());
    }

    #[tokio::test]
    async fn consecutive_requests_are_spaced() {
        let state = NcbiState::new();
        let start = Instant::now();
        state.wait_for_gate().await;
        state.wait_for_gate().await;
        assert!(
            start.elapsed() >= RATE_SPACING,
            "{} ms",
            start.elapsed().as_millis()
        );
    }
}
