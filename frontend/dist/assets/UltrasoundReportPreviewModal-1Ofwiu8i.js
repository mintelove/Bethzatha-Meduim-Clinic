import{r as A,j as e}from"./vendor-react-0VF9nh5q.js";import{p as T,c as I}from"./DashboardLayout-C2kDYsmt.js";import{O as C,f as L,G as p}from"./index-_IpsGUvv.js";import"./PaymentSuccessToast-cjAvh5CA.js";import{ar as z,ap as F,a0 as P,d as U}from"./vendor-icons-DKxYiywk.js";const $=`
  @page {
    size: A4 portrait;
    margin: 12mm 14mm;
  }
  *, *::before, *::after {
    box-sizing: border-box !important;
  }
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    background: #ffffff !important;
    color: #0f172a !important;
    font-family: Arial, Helvetica, sans-serif;
    font-size: 12.5px;
    line-height: 1.5;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  .us-a4-sheet {
    width: 100% !important;
    max-width: none !important;
    margin: 0 !important;
    padding: 0 !important;
    background: #ffffff !important;
    color: #0f172a !important;
    box-shadow: none !important;
    border: none !important;
    border-radius: 0 !important;
  }
  .us-a4-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    padding-bottom: 10px;
    border-bottom: 2px solid #0284c7;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-brand {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .us-a4-logo {
    width: 54px;
    height: 54px;
    object-fit: contain;
    border-radius: 8px;
    border: 1px solid #cbd5e1;
  }
  .us-a4-title-band {
    margin-top: 10px;
    padding: 7px 10px;
    background: #f0f9ff;
    border-left: 4px solid #0284c7;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-patient-grid {
    margin-top: 10px;
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 5px 14px;
    padding: 8px 10px;
    border-radius: 6px;
    background: #f8fafc;
    border: 1px solid #cbd5e1;
    font-size: 11.5px;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-section {
    margin-top: 11px;
    page-break-inside: auto;
    break-inside: auto;
  }
  .us-a4-section h4 {
    font-size: 11.5px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #0369a1;
    margin: 0 0 5px 0;
    border-bottom: 1px solid #cbd5e1;
    padding-bottom: 3px;
    page-break-after: avoid;
    break-after: avoid;
  }
  .us-a4-finding-item {
    padding: 4px 0;
    border-bottom: 1px dashed #e2e8f0;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-finding-item:last-child {
    border-bottom: none;
  }
  .us-a4-anatomy-block {
    margin-bottom: 8px;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-anatomy-heading {
    font-weight: 800;
    color: #0369a1;
    font-size: 12px;
    margin-bottom: 2px;
    page-break-after: avoid;
    break-after: avoid;
  }
  .us-a4-rich-body {
    color: #0f172a;
    font-size: 12.5px;
    line-height: 1.55;
    word-break: break-word;
  }
  .us-a4-rich-body h1, .us-a4-rich-body h2, .us-a4-rich-body h3 {
    color: #0369a1;
    margin: 8px 0 4px 0;
    page-break-after: avoid;
    break-after: avoid;
  }
  .us-a4-rich-body p {
    margin: 0 0 6px 0;
  }
  .us-a4-rich-body ul, .us-a4-rich-body ol {
    margin: 4px 0 8px 18px;
    padding: 0;
  }
  .us-a4-rich-body img {
    max-width: 100%;
    height: auto;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-rich-body table, .us-a4-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 11.5px;
    margin: 6px 0;
  }
  .us-a4-rich-body th, .us-a4-rich-body td, .us-a4-table th, .us-a4-table td {
    border: 1px solid #cbd5e1;
    padding: 5px 7px;
    text-align: left;
  }
  .us-a4-table th {
    background: #f1f5f9;
    font-weight: 700;
  }
  .us-a4-table tr, .us-a4-rich-body tr {
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-impression-box {
    padding: 8px 11px;
    border-radius: 6px;
    background: #f0f9ff;
    border: 1.5px solid #0284c7;
    border-left: 4px solid #0284c7;
    font-weight: 700;
    white-space: pre-wrap;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .us-a4-signature {
    margin-top: 18px;
    padding-top: 10px;
    border-top: 1px solid #cbd5e1;
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 14px;
    font-size: 11.5px;
    page-break-inside: avoid;
    break-inside: avoid;
  }
`,M=(o,a="Ultrasound Report — Bethzatha Medium Clinic")=>{if(!o||typeof document>"u"){window.print?.();return}try{const i=document.createElement("iframe");i.setAttribute("aria-hidden","true"),i.style.position="fixed",i.style.right="0",i.style.bottom="0",i.style.width="0",i.style.height="0",i.style.border="0",document.body.appendChild(i);const s=i.contentWindow?.document;if(!s){document.body.removeChild(i),window.print?.();return}const c=window.location.origin;s.open(),s.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <base href="${c}" />
    <title>${String(a).replace(/</g,"&lt;")}</title>
    <style>${$}</style>
  </head>
  <body>
    ${o.outerHTML}
  </body>
</html>`),s.close(),setTimeout(()=>{try{i.contentWindow?.focus(),i.contentWindow?.print()}catch{window.print?.()}finally{setTimeout(()=>{i.parentNode&&i.parentNode.removeChild(i)},1200)}},220)}catch{window.print?.()}},_=(o,a,i)=>i?"TEMPLATE PREVIEW":o==="FINALIZED"?`FINALIZED · v${a||1}`:"DRAFT — NOT FINALIZED",O={STANDARD_TEMPLATE:"Standard Ultrasound Template",WORD_EDITOR:"Word-Style Document Report",STRUCTURED_TEMPLATE:"Structured Clinical Report"},W=(o="")=>{const a=String(o||"").trim();return a?a.split(/\n{2,}/).map((s,c)=>{const m=s.split(`
`),r=(m[0]||"").trim();if(/^[A-Z0-9\s&/()\-]+:$/.test(r)){const t=m.slice(1).join(`
`).trim();return e.jsxs("div",{className:"us-a4-anatomy-block",children:[e.jsx("div",{className:"us-a4-anatomy-heading",children:r}),t&&e.jsx("div",{style:{whiteSpace:"pre-wrap",color:"#1e293b",paddingLeft:"0.2rem"},children:t})]},`anat-${c}`)}return e.jsx("p",{style:{margin:"0 0 0.45rem",whiteSpace:"pre-wrap",color:"#1e293b"},children:s},`anat-${c}`)}):e.jsx("p",{style:{margin:0,color:"#64748b"},children:"No findings entered."})};function V({isOpen:o,onClose:a,reportData:i,patient:s,visit:c,doctorName:m,clinicInfo:r,caseReference:u,isTemplatePreview:t=!1,onPrint:f,onDownloadPdf:b,onSaveDraft:j,onFinalize:y,saving:v=!1}){const w=A.useRef(null);if(!o||!i)return null;const h=r?.clinicNameEn||C,R=r?.clinicNameAm||"ቤተዛታ መካከለኛ ክሊኒክ",E=[r?.address||"Addis Ababa, Ethiopia",r?.phone?`Tel: ${r.phone}`:"",r?.email||""].filter(Boolean).join(" · "),l=i.reportMode||"STRUCTURED_TEMPLATE",g=Array.isArray(i.structuredFindings)?i.structuredFindings:[],N=Array.isArray(i.measurements)?i.measurements:[],S=l==="WORD_EDITOR"&&i.richReportHtml?T(i.richReportHtml):"",k=()=>{if(f){f();return}const n=`${i.reportTitle||i.examinationType||"Ultrasound Report"} — ${s?.fullName||h}`;M(w.current,n)};return e.jsx(I,{isOpen:o,onClose:a,size:"xl",title:t?"Ultrasound Report Template Preview":"Ultrasound Report A4 Preview",footer:e.jsxs("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",width:"100%",flexWrap:"wrap",gap:"0.5rem"},children:[e.jsxs("div",{style:{display:"flex",gap:"0.5rem",flexWrap:"wrap"},children:[e.jsx(p,{type:"button",size:"sm",variant:"secondary",leftIcon:e.jsx(z,{size:14}),onClick:k,children:"Print A4 Report"}),b&&e.jsx(p,{type:"button",size:"sm",variant:"secondary",leftIcon:e.jsx(F,{size:14}),onClick:b,children:"Download PDF"})]}),e.jsxs("div",{style:{display:"flex",gap:"0.5rem",flexWrap:"wrap"},children:[e.jsx(p,{type:"button",size:"sm",variant:"ghost",onClick:a,children:"Back to Edit"}),!t&&i.reportStatus!=="FINALIZED"&&j&&e.jsx(p,{type:"button",size:"sm",variant:"secondary",loading:v,leftIcon:e.jsx(P,{size:14}),onClick:j,children:"Save Draft"}),!t&&i.reportStatus!=="FINALIZED"&&y&&e.jsx(p,{type:"button",size:"sm",loading:v,leftIcon:e.jsx(U,{size:14}),onClick:y,children:"Finalize Report"})]})]}),children:e.jsx("div",{className:"us-a4-wrap",children:e.jsxs("article",{ref:w,className:"us-a4-sheet","aria-label":"Printable Ultrasound Report Preview","data-report-mode":l,children:[e.jsxs("header",{className:"us-a4-header",children:[e.jsxs("div",{className:"us-a4-brand",children:[e.jsx("img",{src:r?.clinicLogoUrl||L,alt:h,className:"us-a4-logo",style:{objectFit:"contain"}}),e.jsxs("div",{children:[e.jsx("h2",{style:{fontSize:"1.15rem",fontWeight:900,margin:0,color:"#0f172a"},children:h}),e.jsx("div",{style:{fontSize:"0.8rem",fontWeight:600,color:"#0369a1"},children:R}),e.jsx("div",{style:{fontSize:"0.75rem",color:"#475569"},children:E})]})]}),e.jsxs("div",{style:{textAlign:"right",fontSize:"0.78rem",color:"#334155"},children:[e.jsx("div",{style:{display:"inline-block",padding:"0.2rem 0.55rem",borderRadius:"999px",fontWeight:800,fontSize:"0.7rem",background:i.reportStatus==="FINALIZED"?"#dcfce7":"#fef3c7",color:i.reportStatus==="FINALIZED"?"#166534":"#92400e",border:`1px solid ${i.reportStatus==="FINALIZED"?"#86efac":"#fcd34d"}`},children:_(i.reportStatus,i.version,t)}),e.jsxs("div",{style:{marginTop:"0.3rem"},children:[e.jsx("strong",{children:"Report / Case #:"})," ",i.reportNumber||u||"Pending Save"]}),e.jsxs("div",{children:[e.jsx("strong",{children:"Exam Date:"})," ",i.examinationDate?new Date(i.examinationDate).toLocaleString():new Date().toLocaleString()]})]})]}),e.jsx("div",{className:"us-a4-title-band",children:e.jsxs("div",{children:[e.jsx("div",{style:{fontSize:"0.96rem",fontWeight:900,color:"#0f172a"},children:i.reportTitle||`${i.examinationType||"ULTRASOUND"} REPORT`}),e.jsxs("div",{style:{fontSize:"0.76rem",color:"#334155"},children:["Examination: ",e.jsx("strong",{children:i.examinationType||"Ultrasound Examination"})," · ","Format: ",O[l]||"Ultrasound Report",i.templateNameSnapshot?` · Template: ${i.templateNameSnapshot}`:""]})]})}),e.jsxs("section",{className:"us-a4-patient-grid",children:[e.jsxs("div",{children:[e.jsx("strong",{children:"Patient Name:"})," ",s?.fullName||"Sample / Selected Patient"]}),e.jsxs("div",{children:[e.jsx("strong",{children:"Patient ID:"})," ",s?.patientCode||"BMC-XXXX"]}),e.jsxs("div",{children:[e.jsx("strong",{children:"Visit / Case Ref:"})," ",c?.visitNumber||u||"VIS-XXXX"]}),e.jsxs("div",{children:[e.jsx("strong",{children:"Age / Sex:"})," ",s?.ageYears??"—"," yrs · ",s?.sex||"—"]}),e.jsxs("div",{children:[e.jsx("strong",{children:"Reporting Clinician:"})," ",m||"OPD Physician"]}),e.jsxs("div",{children:[e.jsx("strong",{children:"Branch / Dept:"})," ",h," — Ultrasound"]})]}),l==="WORD_EDITOR"?e.jsxs(e.Fragment,{children:[(i.clinicalIndication?.trim()||i.technique?.trim())&&e.jsxs("section",{className:"us-a4-section",children:[e.jsx("h4",{children:"Clinical Context"}),i.clinicalIndication?.trim()&&e.jsxs("p",{style:{margin:"0 0 0.3rem",color:"#0f172a"},children:[e.jsx("strong",{children:"Clinical Indication:"})," ",i.clinicalIndication]}),i.technique?.trim()&&e.jsxs("p",{style:{margin:0,color:"#0f172a"},children:[e.jsx("strong",{children:"Technique:"})," ",i.technique]})]}),e.jsxs("section",{className:"us-a4-section",children:[e.jsx("h4",{children:"Ultrasound Report Document"}),S?e.jsx("div",{className:"us-a4-rich-body",dangerouslySetInnerHTML:{__html:S}}):e.jsx("p",{style:{margin:0,color:"#64748b"},children:"No Word-style report content entered yet."})]}),i.impression?.trim()&&e.jsxs("section",{className:"us-a4-section",children:[e.jsx("h4",{children:"Impression / Conclusion"}),e.jsx("div",{className:"us-a4-impression-box",style:{color:"#0f172a"},children:i.impression})]}),i.recommendations?.trim()&&e.jsxs("section",{className:"us-a4-section",children:[e.jsx("h4",{children:"Recommendations"}),e.jsx("p",{style:{margin:0,whiteSpace:"pre-wrap",color:"#1e293b"},children:i.recommendations})]})]}):e.jsxs(e.Fragment,{children:[e.jsxs("section",{className:"us-a4-section",children:[e.jsx("h4",{children:"Clinical Indication / History"}),e.jsx("p",{style:{margin:0,whiteSpace:"pre-wrap",color:i.clinicalIndication?"#0f172a":"#64748b"},children:i.clinicalIndication||(t?i.indicationPlaceholder||"Enter clinical indication / presenting symptoms":"Not specified")})]}),(i.technique||t)&&e.jsxs("section",{className:"us-a4-section",children:[e.jsx("h4",{children:"Technique / Modality Protocol"}),e.jsx("p",{style:{margin:0,whiteSpace:"pre-wrap",color:i.technique?"#0f172a":"#64748b"},children:i.technique||i.techniquePlaceholder||"Enter examination technique and transducer details"})]}),i.comparison?.trim()&&e.jsxs("section",{className:"us-a4-section",children:[e.jsx("h4",{children:"Comparison"}),e.jsx("p",{style:{margin:0,whiteSpace:"pre-wrap",color:"#0f172a"},children:i.comparison})]}),e.jsxs("section",{className:"us-a4-section",children:[e.jsx("h4",{children:l==="STANDARD_TEMPLATE"?"Anatomical & Clinical Findings":"Sonographic Findings"}),l==="STRUCTURED_TEMPLATE"&&g.length>0?e.jsxs("div",{children:[g.map((n,d)=>e.jsxs("div",{className:"us-a4-finding-item",children:[e.jsxs("strong",{style:{color:"#0f172a"},children:[n.title,n.required?" *":"",":"]})," ",e.jsx("span",{style:{color:n.value?.trim()?"#1e293b":"#64748b",whiteSpace:"pre-wrap"},children:n.value?.trim()?n.value:t?`[Placeholder: ${n.placeholder||"Enter finding"}]`:"Not documented yet"})]},`${n.key||n.title}-${d}`)),(()=>{const n=g.filter(x=>x.value?.trim()).map(x=>`${x.title}: ${x.value.trim()}`).join(`
`).trim(),d=String(i.findings||"").trim();return!d||d===n?null:e.jsxs("div",{className:"us-a4-finding-item",children:[e.jsx("strong",{style:{color:"#0f172a"},children:"Additional Sonographic Notes:"})," ",e.jsx("span",{style:{color:"#1e293b",whiteSpace:"pre-wrap"},children:d})]})})()]}):W(i.findings)]}),l==="STRUCTURED_TEMPLATE"&&N.length>0&&e.jsxs("section",{className:"us-a4-section",children:[e.jsx("h4",{children:"Biometry & Measurements"}),e.jsxs("table",{className:"us-a4-table",children:[e.jsx("thead",{children:e.jsxs("tr",{children:[e.jsx("th",{children:"Parameter"}),e.jsx("th",{children:"Measured Value"}),e.jsx("th",{children:"Unit"}),e.jsx("th",{children:"Reference Note"})]})}),e.jsx("tbody",{children:N.map((n,d)=>e.jsxs("tr",{children:[e.jsxs("td",{children:[e.jsx("strong",{children:n.label}),n.required?" *":""]}),e.jsx("td",{style:{color:n.value?.trim()?"#0f172a":"#64748b"},children:n.value?.trim()?n.value:t?n.placeholder||"Enter measurement":"—"}),e.jsx("td",{children:n.unit||"—"}),e.jsx("td",{children:n.referenceNote||"—"})]},`${n.key||n.label}-${d}`))})]})]}),e.jsxs("section",{className:"us-a4-section",children:[e.jsx("h4",{children:"Impression / Conclusion"}),e.jsx("div",{className:"us-a4-impression-box",style:{color:i.impression?.trim()?"#0f172a":"#64748b"},children:i.impression?.trim()?i.impression:t?i.impressionPlaceholder||"Enter concise diagnostic impression / conclusion":"Impression pending"})]}),(i.recommendations?.trim()||t)&&e.jsxs("section",{className:"us-a4-section",children:[e.jsx("h4",{children:"Recommendations"}),e.jsx("p",{style:{margin:0,whiteSpace:"pre-wrap",color:i.recommendations?.trim()?"#1e293b":"#64748b"},children:i.recommendations?.trim()?i.recommendations:i.recommendationsPlaceholder||"Enter follow-up or clinical correlation recommendations"})]})]}),i.attachments?.length>0&&e.jsxs("section",{className:"us-a4-section",children:[e.jsx("h4",{children:"Attached Sonographic Captures"}),e.jsx("div",{style:{display:"flex",gap:"0.6rem",flexWrap:"wrap",marginTop:"0.35rem"},children:i.attachments.map((n,d)=>e.jsxs("figure",{style:{margin:0,width:"130px"},children:[e.jsx("img",{src:n.url,alt:n.name,style:{width:"100%",height:"82px",objectFit:"cover",borderRadius:"6px",border:"1px solid #cbd5e1"}}),e.jsx("figcaption",{style:{fontSize:"0.7rem",color:"#475569",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"},children:n.name})]},`${n.name}-${d}`))})]}),e.jsxs("footer",{className:"us-a4-signature",children:[e.jsxs("div",{children:[e.jsxs("div",{children:[e.jsx("strong",{children:"Examined & Reported By:"})," ",m||"OPD Physician"]}),e.jsxs("div",{style:{color:"#475569",fontSize:"0.74rem",marginTop:"0.2rem"},children:["Report Date: ",new Date().toLocaleDateString()," ·"," ",r?.labReportFooterNote||`${h} — Electronically Verified Ultrasound Report`]})]}),e.jsxs("div",{style:{textAlign:"right"},children:[e.jsx("div",{style:{width:"185px",borderBottom:"1px solid #475569",height:"24px"}}),e.jsx("div",{style:{fontSize:"0.74rem",color:"#475569",marginTop:"0.2rem"},children:"Physician / Radiologist Signature & Stamp"})]})]})]})})})}export{V as U};
