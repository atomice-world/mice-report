// 나라장터 수집기 (공공데이터포털 공식 OpenAPI 버전, 브라우저 탭 불필요).
//   eval(await fs.readFile('<skill>/scripts/g2b_api.js','utf8'));
//   const g2b = await miceG2BApi.collect({ now: new Date() });
// 반환 형식은 g2b_collect.js(miceG2B.collect)와 동일: { bids, prespecs, wins, stats }
// 인증키: <skill>/.secrets/datagokr_service_key.txt (Aside Vault "공공데이터포털 - 조달청 나라장터 API 인증키"에도 백업)
// 개발계정 한도: 상세기능별 1일 1,000회. 한 번 실행에 약 80~100회 사용.
globalThis.miceG2BApi = (() => {
  const SKILL = 'C:\\Users\\USER\\.aside\\u\\0\\skills\\user\\mice-pco-daily-report';
  const BID = 'https://apis.data.go.kr/1230000/ad/BidPublicInfoService02';
  const SPEC = 'https://apis.data.go.kr/1230000/ao/HrcspSsstndrdInfoService';
  const WIN = 'https://apis.data.go.kr/1230000/as/ScsbidInfoService';
  const KWS = ['포럼','컨퍼런스','콘퍼런스','세미나','심포지엄','학술대회','국제회의','박람회','설명회','상담회','총회','워크숍','워크샵','컨벤션','엑스포','성과보고회','학회','국제행사','행사 대행','행사대행','행사 운영','행사운영','성과공유회','공유회','교류회','성과교류회','페어','위크','로드쇼','네트워킹','서밋','의 날','데이 운영','데이 행사','Day','투자설명회','라운드테이블','팸투어','초청 행사','학술행사'];
  const CORE_KW = ['포럼','컨퍼런스','콘퍼런스','세미나','심포지엄','학술대회','국제회의','학회','총회','상담회','설명회','성과보고회','성과공유회','컨벤션','엑스포','박람회','워크숍','워크샵','국제행사','공유회','교류회','페어','위크','로드쇼','네트워킹','서밋','의 날','Day','DAY','투자설명회','라운드테이블','팸투어','학술행사','데이'];
  const BORDER = ['축제','페스티벌','페스타','졸업식','입학식','학위수여식','시상식','기념식','신년인사회','입학박람회','채용박람회','채용 박람회','취업박람회','잡 페어','잡페어','직무박람회','일자리','교육과정','연수','훈련','설치','제작','임대','임차','시스템','플랫폼','웹사이트','유지보수','구축','측량','공사','설계','타당성','기본계획','영상','홍보물','홍보관','전시관','기념품','캠프','경진대회','해커톤','공연','조성','콘텐츠','신입직원','참관','장터','마켓','부스'];
  const hasKw = (name, w) => w === '데이' ? /데이(?!터)/.test(name) : name.includes(w);
  const tierOf = name => !CORE_KW.some(w => hasKw(name, w)) ? 'event' : (BORDER.some(w => name.includes(w)) ? 'border' : 'core');
  const won = n => (n === null || n === undefined || n === '' || isNaN(Number(n)) || Number(n) === 0) ? '' : Number(n).toLocaleString('ko-KR') + '원';
  const kst = s => { const m = String(s || '').match(/(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/); return m ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`) : null; };
  const mmdd = d => { if (!d) return ''; const k = new Date(d.getTime() + 9 * 3600e3).toISOString(); return `${k.slice(5, 7)}-${k.slice(8, 10)} ${k.slice(11, 16)}`; };
  const stamp = (d, end) => { const k = new Date(d.getTime() + 9 * 3600e3).toISOString(); return k.slice(0, 10).replace(/-/g, '') + (end ? '2359' : '0000'); };
  const addDays = (d, n) => new Date(d.getTime() + n * 86400e3);
  const link = (no, ord) => `https://www.g2b.go.kr/link/PNPE027_01/single/?bidPbancNo=${no}&bidPbancOrd=${ord}`;
  let KEY = null, CALLS = 0;
  async function key() {
    if (!KEY && typeof process !== 'undefined' && process.env && process.env.DATA_GO_KR_KEY) KEY = process.env.DATA_GO_KR_KEY.trim();   // GitHub Actions
    if (!KEY) KEY = (await fs.readFile(SKILL + '\\.secrets\\datagokr_service_key.txt', 'utf8')).trim();
    return KEY; }
  async function call(url, params) {
    const q = new URLSearchParams({ ServiceKey: await key(), type: 'json', pageNo: '1', numOfRows: '999', ...params });
    for (let t = 0; t < 3; t++) {
      CALLS++;
      try { const r = await fetch(url + '?' + q); const txt = await r.text(); const j = JSON.parse(txt);
        const h = j.response?.header || j['nkoneps.com.response.ResponseError']?.header || {};
        if (h.resultCode && h.resultCode !== '00') throw new Error(`${h.resultCode} ${h.resultMsg}`);
        const items = j.response?.body?.items; return { items: Array.isArray(items) ? items : (items?.item ? [].concat(items.item) : []), total: +(j.response?.body?.totalCount || 0) };
      } catch (e) { if (t === 2 || /^(07|10|12|20|22|30|31|32)\b/.test(e.message)) throw e; await sleep(800); }
    }
  }
  async function pool(tasks, conc = 10) { const out = new Array(tasks.length); let i = 0; const errs = [];
    await Promise.all(Array.from({ length: conc }, async () => { while (i < tasks.length) { const k = i++; try { out[k] = await tasks[k](); } catch (e) { errs.push(e.message); out[k] = null; } } }));
    return { out, errs }; }
  // 조회기간 제한(2026-11-11부터 7일 초과 시 07 에러) → 6일 구간 분할
  const windows = (now, days, span = 6) => { const w = []; for (let s = days; s > 0; s -= span) w.push([addDays(now, -s), addDays(now, -Math.max(0, s - span))]); return w; };


  // ---------- 분류 스윕: 키워드 없이 용역 입찰공고 전체를 훑어 행사·회의·전시 기획대행 분류만 추린다 ----------
  // 공공조달분류: 회의기획및대행서비스 / 국제행사기획및대행서비스 / 전시회기획및대행서비스 / 기타행사기획및대행서비스
  const SWEEP_CLS = /회의기획|국제행사기획|전시회기획|기타행사기획/;
  // 제목 보조어: 영문 표기·키워드 목록에 없던 회의형 단어 (2026-12-10 'REAIM 아태지역협의회 운영대행사(PCO)', 'R&D Conference' 누락 사례)
  const SWEEP_EXTRA = /PCO|협의회|토론회|간담회|쇼케이스|콘서트형|Conference|Forum|Symposium|Summit|Workshop|Seminar|Congress|Expo|Fair/i;
  async function sweep(opts = {}) {
    // 모든 구간의 첫 페이지를 병렬로 받아 총건수를 확인한 뒤, 나머지 페이지도 한 풀에서 병렬 처리(2026-12-11 113초 → 단축)
    const now = opts.now || new Date(); const t0 = Date.now(); const errors = []; const out = []; const conc = opts.conc || 12;
    const keep = items => { for (const it of items || []) { const nm = String(it.bidNtceNm || '');
      if (SWEEP_CLS.test(it.pubPrcrmntClsfcNm || '') || KWS.some(w => nm.includes(w)) || SWEEP_EXTRA.test(nm)) out.push(it); } };
    const ps = windows(now, opts.days || 36).map(([a, b]) => ({ inqryDiv: '1', inqryBgnDt: stamp(a), inqryEndDt: stamp(b, true) }));
    const r1 = await pool(ps.map(p => () => call(BID + '/getBidPblancListInfoServc02', p)), conc); errors.push(...r1.errs);
    const rest = [];
    r1.out.forEach((x, i) => { if (!x) return; keep(x.items); const pages = Math.ceil((x.total || 0) / 999);
      for (let pg = 2; pg <= pages; pg++) rest.push(() => call(BID + '/getBidPblancListInfoServc02', { ...ps[i], pageNo: String(pg) })); });
    const r2 = await pool(rest, conc); errors.push(...r2.errs); r2.out.forEach(x => x && keep(x.items));
    return { raw: out, stats: { sweepRaw: out.length, calls: ps.length + rest.length, sec: Math.round((Date.now() - t0) / 1000), errors } };
  }

  async function collect(opts = {}) {
    const now = opts.now || new Date(); CALLS = 0;
    const maxPrice = opts.maxPrice || 300000000, maxBudget = Math.round(maxPrice * 1.1);
    const stats = {}; const errors = [];
    // ---------- 입찰공고 (용역) ----------
    const tasks = []; if (!opts.sweepRaw) for (const kw of KWS) for (const [a, b] of windows(now, opts.bidDays || 36))   // sweepRaw가 있으면 키워드 검색 생략(스윕이 상위집합)
      tasks.push(async () => ({ kw, ...(await call(BID + '/getBidPblancListInfoServcPPSSrch02', { inqryDiv: '1', inqryBgnDt: stamp(a), inqryEndDt: stamp(b, true), bidNtceNm: kw })) }));
    let r = await pool(tasks); errors.push(...r.errs);
    const map = new Map();
    for (const res of r.out) for (const x of res?.items || []) { const p = map.get(x.bidNtceNo); if (!p || x.bidNtceOrd > p.bidNtceOrd) map.set(x.bidNtceNo, { ...x, _kw: res.kw }); }
    stats.bidRaw = map.size;
    // 분류 스윕(sweep) 결과 병합: 제목에 키워드가 없는 공고(예: '…협의회 운영대행사(PCO) 선정')를 공공조달분류로 보완
    for (const x of opts.sweepRaw || []) { const p = map.get(x.bidNtceNo); if (!p || x.bidNtceOrd > p.bidNtceOrd) map.set(x.bidNtceNo, { ...x, _kw: p?._kw || ('분류:' + (x.pubPrcrmntClsfcNm || '')) }); }
    stats.sweepRaw = (opts.sweepRaw || []).length;
    const bids = [];
    for (const x of map.values()) {
      if (/취소/.test(x.ntceKindNm || '')) continue;
      // 직찰·우편 입찰은 입찰마감이 비어 있음 → 개찰일시를 마감으로 사용(개찰이 지났으면 제외)
      const dl0 = kst(x.bidClseDt), dl = dl0 || kst(x.opengDt), posted = kst(x.bidNtceDt);
      if (dl && dl <= now) continue; if (!dl && posted && posted < addDays(now, -30)) continue;
      const prsp = Number(x.presmptPrce) || 0, alot = Number(x.asignBdgtAmt) || 0;
      if (prsp ? prsp > maxPrice : (alot ? alot > maxBudget : true)) continue;
      const name = String(x.bidNtceNm || '').trim(), oder = x.ntceInsttNm || '', dmst = x.dminsttNm || '';
      let tier = tierOf(name); if (tier === 'event' && /국제행사|회의/.test(x.pubPrcrmntClsfcNm || '')) tier = 'core';
      if (tier === 'event' && /^분류:/.test(x._kw || '') && /기타행사|전시회기획/.test(x.pubPrcrmntClsfcNm || '')) tier = 'border';   // 분류로만 잡힌 일반 행사 → 편집 검토 대상
      bids.push({ name, org: dmst && dmst !== oder ? `${oder}·${dmst}` : oder, prspPrce: prsp ? won(prsp) : `${won(alot)} (배정예산, 추정가격 미표기)`, prsp, alot,
        deadline: dl ? mmdd(dl) : '', deadlineISO: dl?.toISOString() || null, ...(dl && !dl0 ? { deadlineFrom: '개찰' } : {}), postedISO: posted?.toISOString() || null, posted: mmdd(posted),
        bidPbancNo: x.bidNtceNo, bidPbancOrd: x.bidNtceOrd, url: link(x.bidNtceNo, x.bidNtceOrd), status: x.ntceKindNm, method: String(x.sucsfbidMthdNm || x.cntrctCnclsMthdNm || '').split('-')[0],
        kind: x.srvceDivNm || '용역', category: x.pubPrcrmntClsfcNm || '', kw: x._kw, tier });
    }
    bids.sort((a, b) => (b.deadline || '99').localeCompare(a.deadline || '99'));
    // ---------- 사전규격 (용역) ----------
    r = await pool(KWS.map(kw => async () => ({ kw, ...(await call(SPEC + '/getPublicPrcureThngInfoServcPPSSrch', { inqryDiv: '1', inqryBgnDt: stamp(addDays(now, -(opts.prespecDays || 10))), inqryEndDt: stamp(now, true), prdctClsfcNoNm: kw })) })));
    errors.push(...r.errs);
    const smap = new Map(); for (const res of r.out) for (const x of res?.items || []) if (!smap.has(x.bfSpecRgstNo)) smap.set(x.bfSpecRgstNo, { ...x, _kw: res.kw });
    stats.prespecRaw = smap.size;
    const prespecs = [];
    for (const x of smap.values()) { const amt = Number(x.asignBdgtAmt) || 0; if (amt <= 1000000 || amt > maxBudget) continue;
      const ddl = kst(x.opninRgstClseDt); if (ddl && ddl < now) continue; const pub = kst(x.rcptDt || x.rgstDt); const name = String(x.prdctClsfcNoNm || '').trim();
      prespecs.push({ name, org: x.rlDminsttNm || x.orderInsttNm, amount: `${won(amt)} (배정예산, VAT포함)`, amountNum: amt, opinionDeadline: ddl ? mmdd(ddl) : '', opinionDeadlineISO: ddl?.toISOString() || null,
        published: pub ? mmdd(pub).replace('-', '/') : '', publishedISO: pub?.toISOString() || null, bfSpecRegNo: x.bfSpecRgstNo, status: '', kw: x._kw, tier: tierOf(name) }); }
    prespecs.sort((a, b) => (b.publishedISO || '').localeCompare(a.publishedISO || ''));
    // ---------- 최종낙찰자 (용역, 최근 winDays 개찰) ----------
    r = await pool(KWS.map(kw => async () => ({ kw, ...(await call(WIN + '/getScsbidListSttusServcPPSSrch', { inqryDiv: '2', inqryBgnDt: stamp(addDays(now, -(opts.winDays || 6))), inqryEndDt: stamp(now, true), bidNtceNm: kw })) })));
    errors.push(...r.errs);
    const wmap = new Map(); for (const res of r.out) for (const x of res?.items || []) { const k = x.bidNtceNo + '-' + x.bidNtceOrd; if (!wmap.has(k)) wmap.set(k, x); }
    // 회원사 낙찰: 키워드와 무관하게 '등록일' 기준 전체 용역 낙찰을 훑어 회원사 낙찰을 찾는다
    // (협상에 의한 계약은 개찰 후 1~3주 뒤에 최종낙찰자가 등록되므로 개찰일 기준 검색으로는 빠짐)
    const normCo = s => String(s || '').replace(/주식회사|\(주\)|㈜|\(사\)|사단법인|유한회사|\(유\)|협동조합|\s|\(|\)/g, '').toLowerCase();
    const memSet = new Set((opts.members || []).map(normCo));
    if (memSet.size) {
      for (const div of ['1', '2']) for (const [a, b] of windows(now, opts.memberWinDays || 18)) {
        for (let pg = 1; pg <= 15; pg++) {
          let res; try { res = await call(WIN + '/getScsbidListSttusServcPPSSrch', { inqryDiv: div, inqryBgnDt: stamp(a), inqryEndDt: stamp(b, true), pageNo: String(pg) }); } catch (e) { errors.push(e.message); break; }
          for (const x of res.items) if (memSet.has(normCo(x.bidwinnrNm))) { const k = x.bidNtceNo + '-' + x.bidNtceOrd; if (!wmap.has(k)) wmap.set(k, { ...x, _member: true }); else wmap.get(k)._member = true; }
          if (res.items.length < 999) break;
        }
      }
    }
    const wl = [...wmap.values()].filter(x => x._member || tierOf(x.bidNtceNm || '') !== 'event' || opts.allWins);
    // 금액 규칙용 공고 정보 (협상 = 배정예산·사업금액 중 큰 값)
    const info = await pool(wl.map(x => async () => (await call(BID + '/getBidPblancListInfoServc02', { inqryDiv: '2', bidNtceNo: x.bidNtceNo })).items));
    const wins = wl.map((x, i) => { const bi = (info.out[i] || []).find(b => b.bidNtceOrd === x.bidNtceOrd) || (info.out[i] || [])[0] || {};
      const nego = /협상/.test(bi.sucsfbidMthdNm || bi.cntrctCnclsMthdNm || ''); const alot = Number(bi.asignBdgtAmt) || 0, biz = Math.round((Number(bi.presmptPrce) || 0) * 1.1);
      const od = kst(x.rlOpengDt); const name = String(x.bidNtceNm || '').trim();
      return { winner: x.bidwinnrNm, name, org: x.dminsttNm, amount: nego ? (alot >= biz ? `${won(alot)} (배정예산)` : `${won(biz)} (사업금액)`) : `${won(x.sucsfbidAmt)} (낙찰금액)`, bidAmt: Number(x.sucsfbidAmt) || null,
        openDate: od ? mmdd(od).slice(0, 5) : '', openISO: od?.toISOString() || null, method: String(bi.sucsfbidMthdNm || '').split('-')[0], bidPbancNo: x.bidNtceNo, bidPbancOrd: x.bidNtceOrd,
        url: link(x.bidNtceNo, x.bidNtceOrd), tier: tierOf(name), bizno: x.bidwinnrBizno, member: !!x._member, regDate: String(x.rgstDt || '').slice(0, 10) }; }).sort((a, b) => (b.openISO || '').localeCompare(a.openISO || ''));
    // 회원사 낙찰 누적 캐시: 공식 API가 같은 조건에도 결과가 들쭉날쭉해, 한 번 잡힌 회원사 낙찰은 references/member_wins.json에 보관하고 매번 합친다(최근 60일)
    if (memSet.size) {
      const CF = SKILL + '\\references\\member_wins.json'; let cache = [];
      try { cache = JSON.parse(await fs.readFile(CF, 'utf8')); } catch (e) {}
      const byK = new Map(cache.map(w => [w.bidPbancNo + '-' + w.bidPbancOrd, w]));
      for (const w of wins) if (w.member) byK.set(w.bidPbancNo + '-' + w.bidPbancOrd, { ...w, cachedAt: byK.get(w.bidPbancNo + '-' + w.bidPbancOrd)?.cachedAt || now.toISOString() });
      const cut = addDays(now, -60).toISOString();
      cache = [...byK.values()].filter(w => !w.openISO || w.openISO >= cut);
      try { await fs.writeFile(CF, JSON.stringify(cache, null, 1)); } catch (e) {}
      const have = new Set(wins.map(w => w.bidPbancNo + '-' + w.bidPbancOrd));
      for (const w of cache) if (!have.has(w.bidPbancNo + '-' + w.bidPbancOrd)) wins.push({ ...w, member: true, fromCache: true });
      wins.sort((p, q) => (q.openISO || '').localeCompare(p.openISO || ''));
      stats.memberWins = wins.filter(w => w.member).length;
    }
    Object.assign(stats, { bids: bids.length, prespecs: prespecs.length, wins: wins.length, apiCalls: CALLS, errors: [...new Set(errors)].slice(0, 5) });
    return { generatedAt: now.toISOString(), source: 'data.go.kr', bids, prespecs, wins, stats };
  }
  return { collect, sweep, KWS, CORE_KW, BORDER, tierOf };
})();
