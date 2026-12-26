/**
 * Standard Ultrasound Template Library
 * Reused directly from ETU Diagnostic Laboratory (22 standardized clinical ultrasound templates).
 * Every template contains structured anatomical headings and editable clinical text.
 * Clinicians MUST review and customize all pre-populated findings before finalizing.
 */

export const ETU_ULTRASOUND_SUBCATEGORIES = [
  'All',
  'Abdominal & Pelvic',
  'Obstetric & Gynecology',
  'Small Parts & MSK',
  'Vascular & Doppler',
];

export const ETU_ULTRASOUND_TEMPLATES = [
  {
    "key": "abdominal_us",
    "name": "Abdominal Ultrasound",
    "category": "Ultrasound",
    "examination": "ABDOMINAL ULTRASOUND",
    "clinicalInformation": "Abdominal pain, dyspepsia, general medical checkup.",
    "technique": "Real-time gray-scale and Color Doppler ultrasound examination of the abdomen using curved-array transducer (3.5–5.0 MHz).",
    "comparison": "None available.",
    "findings": "LIVER:\nNormal in size, smooth surface contour, and uniform parenchymal echogenicity.\nNo focal solid or cystic mass lesion. Intrahepatic bile ducts and hepatic vasculature are normal in caliber.\n\nGALLBLADDER & BILIARY TREE:\nGallbladder is well-distended with thin, smooth wall (<3 mm). Lumen is echo-free without calculus or polyp.\nCommon bile duct (CBD) is of normal caliber (measuring <6 mm).\n\nPANCREAS:\nHead, body, and visualized tail of the pancreas demonstrate normal size, contour, and homogeneous echotexture. Main pancreatic duct is not dilated.\n\nSPLEEN:\nNormal in size and parenchymal reflectivity. Bipolar length measures within normal limits (<12 cm). No focal splenic lesion.\n\nKIDNEYS:\nRight and left kidneys are normal in size, anatomic position, and renal axis.\nNormal cortical thickness and preserved corticomedullary differentiation.\nNo hydronephrosis, calculus, or solid/cystic renal parenchymal lesion bilaterally.\n\nGREAT VESSELS & RETROPERITONEUM:\nAbdominal aorta and inferior vena cava demonstrate normal caliber and flow dynamics.\nNo para-aortic lymphadenopathy. No free intraperitoneal fluid (ascites) in the hepatorenal recess (Morison's pouch) or splenorenal space.",
    "impression": "Normal Abdominal Ultrasound study. Preserved liver, gallbladder, pancreas, spleen, and bilateral kidneys with no focal lesion, cholelithiasis, or hydronephrosis.",
    "recommendation": "Clinical correlation recommended.",
    "id": "abdominal_us",
    "subCategory": "Abdominal & Pelvic",
    "sortOrder": 1,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "abdominopelvic_us_female",
    "name": "Abdominopelvic Ultrasound — Female",
    "category": "Ultrasound",
    "examination": "ABDOMINOPELVIC ULTRASOUND (FEMALE)",
    "clinicalInformation": "Abdominal / lower pelvic pain, menstrual irregularity, general health check.",
    "technique": "Transabdominal real-time B-mode and Color Doppler ultrasound of the abdomen and pelvis.",
    "comparison": "None available.",
    "findings": "UPPER ABDOMEN:\nLiver: Normal size, smooth margins, and homogeneous echotexture without focal lesion.\nGallbladder: Normal wall thickness, anechoic lumen, no gallstones. CBD is not dilated.\nPancreas & Spleen: Normal dimensions and uniform parenchymal reflectivity.\nKidneys: Both kidneys demonstrate normal size, cortical thickness, and corticomedullary differentiation without calculi or hydronephrosis.\n\nPELVIC VISCERA:\nUrinary Bladder: Adequately distended with thin, smooth wall. Lumen is clear without calculus, mass, or debris.\nUterus: Anteverted, normal in size and contour with homogeneous myometrial echogenicity. No leiomyoma or adenomyosis.\nEndometrium: Regular, midline, and of normal thickness appropriate for menstrual status.\nOvaries: Right and left ovaries show normal dimensions and stroma with normal physiologic follicles. No cyst, dermoid, or adnexal mass.\nPouch of Douglas: No free pelvic fluid or collection.",
    "impression": "Normal Female Abdominopelvic Ultrasound study. Unremarkable upper abdominal organs and normal pelvic viscera without uterine fibroids, adnexal mass, or free fluid.",
    "recommendation": "Clinical correlation recommended.",
    "id": "abdominopelvic_us_female",
    "subCategory": "Abdominal & Pelvic",
    "sortOrder": 2,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "abdominopelvic_us_male",
    "name": "Abdominopelvic Ultrasound — Male",
    "category": "Ultrasound",
    "examination": "ABDOMINOPELVIC ULTRASOUND (MALE)",
    "clinicalInformation": "Abdominal pain, urinary frequency, general health check.",
    "technique": "Transabdominal real-time B-mode and Color Doppler ultrasound of the abdomen and pelvis.",
    "comparison": "None available.",
    "findings": "UPPER ABDOMEN:\nLiver: Normal size and echogenicity without focal lesion. Intrahepatic ducts are normal.\nGallbladder: Thin-walled, lumen echo-free without stone. CBD is normal.\nPancreas & Spleen: Normal dimensions and echotexture.\nKidneys: Normal bilateral renal size, parenchymal thickness, and corticomedullary definition without hydronephrosis or nephrolithiasis.\n\nPELVIC VISCERA:\nUrinary Bladder: Well-distended with thin, regular wall (<3 mm). Lumen is clear without calculus or mass.\nProstate Gland: Normal in size, contour, and homogeneous echotexture. Capsule is intact. Estimated volume is within normal limits (<25 cc). No median lobe intravesical protrusion.\nPost-Void Residual (PVR): Negligible / insignificant post-void residual urine volume.",
    "impression": "Normal Male Abdominopelvic Ultrasound. Unremarkable abdominal organs and normal urinary bladder and prostate gland without benign prostatic hyperplasia or urinary retention.",
    "recommendation": "Clinical correlation recommended.",
    "id": "abdominopelvic_us_male",
    "subCategory": "Abdominal & Pelvic",
    "sortOrder": 3,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "pelvic_us_female",
    "name": "Pelvic Ultrasound — Female",
    "category": "Ultrasound",
    "examination": "PELVIC ULTRASOUND (FEMALE)",
    "clinicalInformation": "Pelvic pain, dysmenorrhea, menorrhagia, fertility assessment.",
    "technique": "Transabdominal pelvic ultrasound with full urinary bladder acoustic window.",
    "comparison": "None available.",
    "findings": "URINARY BLADDER:\nWell-distended with thin, uniform wall. Echo-free lumen with no calculus or intraluminal lesion.\n\nUTERUS & CERVIX:\nUterus is anteverted, measuring normal in dimensions with smooth contour.\nMyometrial echo pattern is homogeneous without focal leiomyoma or focal mass.\nEndometrial stripe is central, well-defined, and uniform in thickness.\nCervical region is unremarkable without Nabothian cysts or cervical mass.\n\nOVARIES & ADNEXA:\nBoth right and left ovaries are visualized with normal size and volume.\nNormal baseline follicular pattern without cystic, solid, or complex adnexal mass.\nNo fluid collection in the pouch of Douglas.",
    "impression": "Normal Female Pelvic Ultrasound. Normal uterus, endometrium, and bilateral ovaries without fibroids, cysts, or pelvic free fluid.",
    "recommendation": "Clinical correlation recommended.",
    "id": "pelvic_us_female",
    "subCategory": "Abdominal & Pelvic",
    "sortOrder": 4,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "pelvic_us_male",
    "name": "Pelvic Ultrasound — Male",
    "category": "Ultrasound",
    "examination": "PELVIC ULTRASOUND (MALE)",
    "clinicalInformation": "Dysuria, urinary hesitancy, prostate evaluation.",
    "technique": "Transabdominal pelvic ultrasound evaluation with pre- and post-void scanning.",
    "comparison": "None available.",
    "findings": "URINARY BLADDER:\nWell-distended pre-void with smooth, regular wall thickness (<3 mm).\nNo mucosal thickening, trabeculation, diverticulum, or intraluminal calculus/mass.\n\nPROSTATE GLAND & SEMINAL VESICLES:\nProstate gland demonstrates normal symmetric configuration with smooth capsule.\nEcho pattern is homogeneous without suspicious focal hypoechoic nodule or gross calcification.\nEstimated prostate dimensions and volume are within normal limits (<25 ml).\nSeminal vesicles are symmetric and unremarkable.\n\nPOST-VOID RESIDUAL:\nComplete / near-complete bladder emptying post-micturition (<20 ml residual urine).",
    "impression": "Normal Male Pelvic Ultrasound. Normal urinary bladder and prostate gland without hypertrophy or significant post-void residual volume.",
    "recommendation": "Clinical correlation recommended.",
    "id": "pelvic_us_male",
    "subCategory": "Abdominal & Pelvic",
    "sortOrder": 5,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "obstetric_us",
    "name": "Obstetric Ultrasound (2nd & 3rd Trimester)",
    "category": "Ultrasound",
    "examination": "OBSTETRIC ULTRASOUND",
    "clinicalInformation": "Routine antenatal surveillance, gestational age and fetal growth assessment.",
    "technique": "Transabdominal real-time obstetric ultrasound scanning.",
    "comparison": "None available.",
    "findings": "FETAL PARAMETERS:\nSingle viable intrauterine pregnancy.\nFetal Presentation: Cephalic / longitudinal lie.\nFetal Heart Motion: Regular and active, within normal rate range (120–160 bpm). Fetal body and limb movements are actively observed.\n\nBIOMETRY:\nBiparietal Diameter (BPD): Normal for gestational age.\nHead Circumference (HC): Normal for gestational age.\nAbdominal Circumference (AC): Normal for gestational age.\nFemur Length (FL): Normal for gestational age.\nEstimated Fetal Weight (EFW): Appropriate for gestational age.\n\nANATOMICAL SURVEY:\nIntracranial anatomy: Ventricles, midline falx, and posterior fossa are unremarkable.\nFetal spine is intact throughout with continuous overlying skin.\nFour-chamber cardiac view is normal. Stomach bubble and urinary bladder are visualized.\nAbdominal wall is intact with normal umbilical cord insertion.\n\nLIQUOR & PLACENTA:\nAmniotic Fluid Index (AFI): Normal volume of amniotic fluid; deepest vertical pocket is within normal range.\nPlacenta: Located anteriorly / posteriorly, clear of the internal cervical os (no placenta previa). Maturity grade is appropriate for gestational age.\nInternal cervical os is closed; cervix measures of adequate length.",
    "impression": "Single live intrauterine pregnancy in cephalic presentation. Fetal biometric parameters and growth are appropriate for gestational age with normal amniotic fluid volume and normal placental position.",
    "recommendation": "Routine antenatal care.",
    "id": "obstetric_us",
    "subCategory": "Obstetric & Gynecology",
    "sortOrder": 6,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "obstetric_bpp_us",
    "name": "Obstetric Ultrasound + Biophysical Profile (BPP)",
    "category": "Ultrasound",
    "examination": "OBSTETRIC ULTRASOUND WITH BIOPHYSICAL PROFILE (BPP)",
    "clinicalInformation": "High-risk antenatal surveillance, assessment of fetal well-being.",
    "technique": "Real-time obstetric sonography with continuous 30-minute dynamic biophysical observation.",
    "comparison": "None available.",
    "findings": "BIOMETRY & GROWTH:\nSingle viable intrauterine fetus with appropriate biometric measurements (BPD, HC, AC, FL) and normal estimated fetal weight.\n\nBIOPHYSICAL PROFILE PARAMETERS (Manning Criteria):\n1. Fetal Breathing Movements: Present (>30 seconds of continuous breathing observed) = Score 2/2\n2. Gross Fetal Body Movements: Present (>3 discrete body/limb movements observed) = Score 2/2\n3. Fetal Tone: Present (>1 active extension with return to flexion of limbs/trunk) = Score 2/2\n4. Amniotic Fluid Volume: Normal (at least one fluid pocket measuring >= 2 cm in two perpendicular planes) = Score 2/2\n5. Fetal Heart Rate Reactivity (NST equivalent): Reactive = Score 2/2\n\nTOTAL BPP SCORE: 10 / 10 (Normal, low risk of fetal asphyxia)\nPlacental position is clear of the internal os. Umbilical cord exhibits normal 3-vessel architecture.",
    "impression": "Single live intrauterine pregnancy with reassuring fetal biophysical profile (Score 10/10) and normal amniotic fluid volume.",
    "recommendation": "Continue standard antenatal care.",
    "id": "obstetric_bpp_us",
    "subCategory": "Obstetric & Gynecology",
    "sortOrder": 7,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "early_pregnancy_us",
    "name": "1st Trimester / Early Pregnancy Ultrasound",
    "category": "Ultrasound",
    "examination": "FIRST TRIMESTER / EARLY PREGNANCY ULTRASOUND",
    "clinicalInformation": "Early pregnancy confirmation, amenorrhea, rule out ectopic pregnancy.",
    "technique": "Real-time transabdominal ultrasound with full bladder.",
    "comparison": "None available.",
    "findings": "INTRAUTERINE FINDINGS:\nA single regular intrauterine gestational sac is demonstrated with well-defined decidual reaction.\nYolk sac is visualized with normal round shape and wall thickness.\nAn active embryonic fetal pole is demonstrated within the sac.\nCrown-Rump Length (CRL): Measures concordant with estimated gestational age.\nEmbryonic cardiac pulsation is clearly identified and regular.\nNo subchorionic hemorrhage or retroplacental hematoma seen.\n\nADNEXA & MYOMETRIUM:\nBoth adnexa are clear without evidence of ectopic gestational sac or complex adnexal mass.\nMyometrium is normal with no significant fibroid. No free fluid in the cul-de-sac.",
    "impression": "Viable early single intrauterine pregnancy with documented embryonic cardiac activity. No features of ectopic gestation or threatened miscarriage.",
    "recommendation": "Routine antenatal surveillance.",
    "id": "early_pregnancy_us",
    "subCategory": "Obstetric & Gynecology",
    "sortOrder": 8,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "scrotal_us",
    "name": "Scrotal & Inguino-Scrotal Ultrasound",
    "category": "Ultrasound",
    "examination": "SCROTAL AND INGUINO-SCROTAL ULTRASOUND",
    "clinicalInformation": "Scrotal pain, swelling, rule out testicular torsion, epididymo-orchitis, hydrocele, or hernia.",
    "technique": "High-resolution real-time gray-scale and Color Doppler sonography using high-frequency linear transducer (7.5–12.0 MHz).",
    "comparison": "None available.",
    "findings": "TESTES:\nRight Testis: Normal in size, anatomic position, and homogeneous parenchymal echogenicity. No focal intratesticular solid or cystic lesion. Normal capsular margin.\nLeft Testis: Normal in size, anatomic position, and homogeneous echotexture. No focal lesion or calcification.\nVascularity: Symmetric and normal testicular arterial blood flow demonstrated bilaterally on Color and spectral Doppler. No evidence of ischemia or torsion.\n\nEPIDIDYMIDES & CORD:\nBilateral epididymal heads, bodies, and tails show normal size and echotexture without enlargement, hypervascularity, or mass.\nSpermatic cords are normal in caliber. Pampiniform plexus veins are normal in diameter with no venous reflux or varicocele on Valsalva maneuver.\n\nSCROTAL SAC & INGUINAL CANALS:\nNo hydrocele, hematocele, or pyocele.\nScrotal wall thickness is within normal limits.\nBilateral inguinal canals are clear with no reducible or non-reducible inguinal hernia.",
    "impression": "Normal Scrotal Ultrasound study. Normal bilateral testes with preserved parenchymal echotexture and symmetric vascularity. No epididymitis, hydrocele, varicocele, or inguinal hernia.",
    "recommendation": "Clinical correlation recommended.",
    "id": "scrotal_us",
    "subCategory": "Small Parts & MSK",
    "sortOrder": 9,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "breast_us",
    "name": "Breast Ultrasound (Bilateral)",
    "category": "Ultrasound",
    "examination": "BILATERAL BREAST ULTRASOUND",
    "clinicalInformation": "Breast pain, palpable lump, screening / clinical evaluation.",
    "technique": "High-resolution real-time B-mode and Color Doppler ultrasound of bilateral breasts and axillary regions using high-frequency linear transducer (10–14 MHz).",
    "comparison": "None available.",
    "findings": "RIGHT BREAST:\nSkin and nipple-areolar complex are normal in thickness without retraction.\nPremammary subcutaneous fat layer is preserved.\nFibroglandular tissue shows symmetric, uniform echotexture with no architectural distortion.\nNo focal solid mass, complex cystic lesion, or suspicious microcalcifications.\nNormal ductal caliber without ductal ectasia.\n\nLEFT BREAST:\nSkin and nipple-areolar complex are unremarkable.\nFibroglandular tissue demonstrates symmetric echotexture without focal mass or architectural distortion.\nNo solid or cystic lesion identified.\n\nAXILLAE:\nBoth right and left axillary regions demonstrate normal lymph nodes with preserved fatty hilum and thin cortex. No suspicious pathologically enlarged axillary lymphadenopathy.",
    "impression": "Normal Bilateral Breast Ultrasound study. No solid mass, suspicious cystic lesion, architectural distortion, or axillary lymphadenopathy (ACR BI-RADS Category 1: Negative).",
    "recommendation": "Routine clinical follow-up as indicated.",
    "id": "breast_us",
    "subCategory": "Small Parts & MSK",
    "sortOrder": 10,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "neck_thyroid_us",
    "name": "Neck / Thyroid Ultrasound",
    "category": "Ultrasound",
    "examination": "NECK AND THYROID ULTRASOUND",
    "clinicalInformation": "Neck swelling, thyroid nodule evaluation, goiter surveillance.",
    "technique": "High-resolution sonography of the thyroid gland and cervical soft tissues using high-frequency linear probe (7.5–12 MHz).",
    "comparison": "None available.",
    "findings": "THYROID GLAND:\nRight Lobe: Normal in dimensions and parenchymal reflectivity with smooth capsule. Echotexture is homogeneous without discrete cystic or solid nodule.\nLeft Lobe: Normal in size and homogeneous echogenicity with intact capsule. No focal lesion.\nIsthmus: Measures normal in thickness with uniform echogenicity.\nVascularity: Normal symmetric parenchymal vascularity on Color Doppler without diffuse hypervascularity ('thyroid inferno').\n\nCERVICAL SOFT TISSUES & LYMPH NODES:\nParathyroid regions are clear without adenoma.\nMajor neck muscles and submandibular/parotid glands are unremarkable.\nBilateral jugular chain lymph nodes are normal in size and architecture with preserved fatty central hilum. No suspicious cervical lymphadenopathy.",
    "impression": "Normal Thyroid and Neck Ultrasound. Normal thyroid gland size, homogeneous parenchymal echotexture without nodules, and no cervical lymphadenopathy.",
    "recommendation": "Clinical correlation recommended.",
    "id": "neck_thyroid_us",
    "subCategory": "Small Parts & MSK",
    "sortOrder": 11,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "chest_us",
    "name": "Chest / Thoracic Ultrasound",
    "category": "Ultrasound",
    "examination": "CHEST / THORACIC ULTRASOUND",
    "clinicalInformation": "Chest pain, dyspnea, rule out pleural effusion, pneumothorax, or consolidation.",
    "technique": "Transthoracic ultrasound of anterior, lateral, and posterior intercostal spaces using linear and phased-array probes.",
    "comparison": "None available.",
    "findings": "PLEURA & LUNG SLIDING:\nBilateral visceral-parietal pleural interfaces demonstrate normal synchronized lung sliding in real time.\nNormal horizontal reverberation A-lines present throughout. No lung point or sonographic sign of pneumothorax.\n\nPARENCHYMA & SUBPLEURAL SPACE:\nNo subpleural consolidation, hepatization, or B-line predominance.\nNo pleural-based mass lesion.\n\nPLEURAL RECESSES:\nBoth costophrenic recesses are sharp and clear.\nNo anechoic or complex pleural effusion bilaterally.\nBilateral hemidiaphragms demonstrate smooth contour and normal respiratory excursion.",
    "impression": "Normal Chest Ultrasound study. Normal lung sliding with no pleural effusion, pneumothorax, or subpleural consolidation.",
    "recommendation": "Clinical correlation recommended.",
    "id": "chest_us",
    "subCategory": "Small Parts & MSK",
    "sortOrder": 12,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "knee_us",
    "name": "Musculoskeletal (Knee) Ultrasound",
    "category": "Ultrasound",
    "examination": "KNEE ULTRASOUND (MUSCULOSKELETAL)",
    "clinicalInformation": "Knee swelling, joint pain, rule out suprapatellar effusion, tendonitis, or Baker cyst.",
    "technique": "High-resolution dynamic musculoskeletal sonography using high-frequency linear probe.",
    "comparison": "None available.",
    "findings": "ANTERIOR COMPARTMENT:\nQuadriceps tendon is continuous with normal fibrillar pattern and intact patellar attachment.\nSuprapatellar pouch and prepatellar space demonstrate no abnormal fluid distension.\nPatellar tendon shows normal thickness, smooth contours, and preserved internal fibrillar architecture.\nInfrapatellar fat pad is homogeneous.\n\nMEDIAL & LATERAL COMPARTMENTS:\nMedial collateral ligament (MCL) is intact and closely applied to the bony margin.\nLateral collateral ligament (LCL) and iliotibial band are continuous with normal morphology.\n\nPOSTERIOR FOSSA (POPLITEAL REGION):\nPopliteal neurovascular bundle is patent.\nGastrocnemius-semimembranosus bursa is clear without distension or popliteal (Baker's) cyst.",
    "impression": "Normal Knee Musculoskeletal Ultrasound. Intact extensor mechanism, no suprapatellar joint effusion, and no Baker cyst or collateral ligament tear.",
    "recommendation": "Clinical correlation recommended.",
    "id": "knee_us",
    "subCategory": "Small Parts & MSK",
    "sortOrder": 13,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "transfontanel_us",
    "name": "Transfontanel (Infant Neurosonogram)",
    "category": "Ultrasound",
    "examination": "TRANSFONTANEL NEUROSONOGRAPHY (INFANT BRAIN ULTRASOUND)",
    "clinicalInformation": "Infant neuro-evaluation, rule out germinal matrix hemorrhage, hydrocephalus, or hypoxic-ischemic injury.",
    "technique": "Multiplanar coronal and sagittal infant cranial sonography through the anterior fontanelle acoustic window.",
    "comparison": "None available.",
    "findings": "VENTRICULAR SYSTEM:\nLateral ventricles are symmetric and normal in caliber without ventriculomegaly or hydrocephalus.\nThird and fourth ventricles are midline and normal in size.\nChoroid plexuses demonstrate smooth contours and homogeneous echogenicity with no intraventricular clot.\n\nBRAIN PARENCHYMA & SULCI:\nCerebral parenchyma demonstrates normal periventricular echogenicity without periventricular leukomalacia (PVL) or parenchymal echodensities.\nInterhemispheric fissure is midline. Cortical sulcal pattern is appropriate for age.\nCaudothalamic grooves are clear bilaterally with no germinal matrix hemorrhage (Grade I-IV GMH absent).\n\nPOSTERIOR FOSSA:\nCerebellar hemispheres, vermis, and cisterna magna are anatomically normal.",
    "impression": "Normal Transfontanel Neurosonography. Normal ventricular dimensions and cerebral parenchymal echogenicity with no hydrocephalus, periventricular leukomalacia, or intracranial hemorrhage.",
    "recommendation": "Clinical correlation recommended.",
    "id": "transfontanel_us",
    "subCategory": "Small Parts & MSK",
    "sortOrder": 14,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "carotid_doppler_us",
    "name": "Carotid Doppler Ultrasound",
    "category": "Ultrasound",
    "examination": "EXTRACRANIAL CAROTID ARTERY DOPPLER ULTRASOUND",
    "clinicalInformation": "Transient ischemic attack (TIA), bruit, stroke risk screening, dizziness.",
    "technique": "High-resolution gray-scale, Color flow Doppler, and pulsed-wave spectral Doppler analysis of the bilateral carotid and vertebral arteries.",
    "comparison": "None available.",
    "findings": "GRAY-SCALE & B-MODE MORPHOLOGY:\nBilateral Common Carotid Arteries (CCA): Normal wall thickness and luminal diameter. Intima-media thickness (IMT) measures normal (<0.9 mm).\nCarotid Bulbs: Smooth luminal margins with no atherosclerotic plaque, calcification, or thrombus.\nInternal Carotid Arteries (ICA): Proximal, mid, and distal cervical segments demonstrate clear lumen without plaque or stenosis.\nExternal Carotid Arteries (ECA): Patent with normal branching.\n\nCOLOR & SPECTRAL FLOW ANALYSIS:\nRight & Left CCA: Uniform wall-to-wall color filling with normal low-resistance spectral waveform. Normal peak systolic velocity (PSV).\nRight & Left ICA: Optimal color flow without filling defects or turbulence. Spectral analysis reveals normal low-resistance arterial flow pattern.\nRight & Left ECA: Normal high-resistance spectral waveform with characteristic temporal tap response.\nVertebral Arteries: Normal caliber, patent lumen, and appropriate antegrade (cephalad) flow bilaterally.\nInternal Jugular Veins: Widely patent and fully compressible with normal respiratory phasicity.",
    "impression": "Normal Extracranial Carotid Doppler Ultrasound. No evidence of hemodynamically significant carotid stenosis, atherosclerotic plaque, or flow disturbance. Normal antegrade vertebral artery flow bilaterally.",
    "recommendation": "Clinical correlation recommended.",
    "id": "carotid_doppler_us",
    "subCategory": "Vascular & Doppler",
    "sortOrder": 15,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "renal_doppler_us",
    "name": "Renal Doppler Ultrasound",
    "category": "Ultrasound",
    "examination": "RENAL ARTERY DOPPLER ULTRASOUND",
    "clinicalInformation": "Hypertension, renal artery stenosis evaluation, renal parenchymal disease.",
    "technique": "Gray-scale, Color Doppler, and pulsed-wave spectral Doppler examination of the abdominal aorta, main renal arteries, and intrarenal arterial branches.",
    "comparison": "None available.",
    "findings": "B-MODE RENAL MORPHOLOGY:\nRight and left kidneys demonstrate normal size, cortical thickness, and corticomedullary differentiation without hydronephrosis or parenchymal thinning.\n\nMAIN RENAL ARTERIES:\nRight and left main renal arteries are traced from aortic origin to renal hilum.\nColor Doppler shows complete luminal filling without focal jetting, aliasing, or post-stenotic turbulence.\nPeak Systolic Velocity (PSV) in main renal arteries is within normal limits (<180 cm/s).\nRenal-Aortic Ratio (RAR) is normal (<3.5).\n\nINTRARENAL DOPPLER:\nInterlobar and segmental renal arteries show sharp systolic upstroke (normal acceleration time <0.07 s).\nResistive Index (RI) is normal bilaterally (normal range 0.55–0.70) with preserved early systolic compliance peak.",
    "impression": "Normal Renal Artery Doppler Ultrasound study. No evidence of hemodynamically significant main or segmental renal artery stenosis. Normal intrarenal resistive indices bilaterally.",
    "recommendation": "Clinical correlation recommended.",
    "id": "renal_doppler_us",
    "subCategory": "Vascular & Doppler",
    "sortOrder": 16,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "lower_limb_venous_doppler",
    "name": "Lower Limb Venous Doppler",
    "category": "Ultrasound",
    "examination": "LOWER LIMB VENOUS DOPPLER ULTRASOUND",
    "clinicalInformation": "Leg swelling, calf pain, rule out deep vein thrombosis (DVT).",
    "technique": "Real-time B-mode compression ultrasonography, Color Doppler, and spectral analysis of the deep and superficial venous system of the lower extremity.",
    "comparison": "None available.",
    "findings": "DEEP VENOUS SYSTEM:\nCommon femoral vein (CFV), femoral vein (FV), deep femoral vein (profunda), and popliteal vein demonstrate normal caliber and thin walls.\nAnterior tibial, posterior tibial, and peroneal veins are patent.\nCompression: All deep veins completely compress with gentle transducer pressure along their entire courses.\nLumen: Anechoic lumen without acute intraluminal thrombus or chronic post-thrombotic changes.\n\nCOLOR & SPECTRAL FLOW:\nSpontaneous flow with respiratory phasicity demonstrated in all evaluated segments.\nNormal augmentation response upon distal limb compression. No venous reflux on Valsalva maneuver.\n\nSUPERFICIAL VENOUS SYSTEM:\nGreat saphenous vein (GSV) and small saphenous vein (SSV) are patent and compressible with competent saphenofemoral and saphenopopliteal junctions. No superficial thrombophlebitis or significant varicosities.",
    "impression": "Normal Lower Extremity Venous Doppler Ultrasound. Complete compressibility and normal flow dynamics across all deep and superficial veins with no evidence of deep vein thrombosis (DVT) or venous insufficiency.",
    "recommendation": "Clinical correlation recommended.",
    "id": "lower_limb_venous_doppler",
    "subCategory": "Vascular & Doppler",
    "sortOrder": 17,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "lower_limb_arterial_doppler",
    "name": "Lower Limb Arterial Doppler",
    "category": "Ultrasound",
    "examination": "LOWER LIMB ARTERIAL DOPPLER ULTRASOUND",
    "clinicalInformation": "Intermittent claudication, peripheral artery disease (PAD), cold extremity.",
    "technique": "Gray-scale, Color flow mapping, and pulsed-wave spectral Doppler analysis of the lower extremity arterial tree.",
    "comparison": "None available.",
    "findings": "GRAY-SCALE & COLOR MAPPING:\nCommon femoral artery, profunda femoris, superficial femoral artery, popliteal artery, anterior tibial, posterior tibial, and dorsalis pedis arteries demonstrate normal caliber and smooth luminal outline.\nNo wall thickening, calcification, or hemodynamically significant stenosis. Complete luminal color filling without flow void or turbulence.\n\nSPECTRAL ANALYSIS:\nAll evaluated arterial segments demonstrate normal, high-resistance triphasic flow waveforms with sharp systolic acceleration, transient early diastolic reversal, and late diastolic forward flow.\nPeak systolic velocities are within normal ranges along the entire limb length.",
    "impression": "Normal Lower Extremity Arterial Doppler Ultrasound. Patent lower limb arterial tree with preserved triphasic waveforms and no evidence of significant peripheral arterial disease (PAD) or stenosis.",
    "recommendation": "Clinical correlation recommended.",
    "id": "lower_limb_arterial_doppler",
    "subCategory": "Vascular & Doppler",
    "sortOrder": 18,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "lower_limb_venous_arterial_doppler",
    "name": "Lower Limb Venous & Arterial Doppler (Combined)",
    "category": "Ultrasound",
    "examination": "LOWER LIMB COMBINED VENOUS AND ARTERIAL DOPPLER",
    "clinicalInformation": "Limb swelling, pain, comprehensive vascular assessment.",
    "technique": "Comprehensive gray-scale, Color flow Doppler, and spectral analysis of both arterial and venous systems of the lower extremity.",
    "comparison": "None available.",
    "findings": "VENOUS SYSTEM:\nCommon femoral, femoral, popliteal, calf deep veins, and saphenous veins are fully compressible under transducer pressure.\nSpontaneous phasic flow with distal augmentation and no evidence of deep or superficial venous thrombosis.\n\nARTERIAL SYSTEM:\nCommon femoral, superficial femoral, popliteal, anterior tibial, posterior tibial, and dorsalis pedis arteries demonstrate normal caliber, smooth walls, and classic triphasic spectral flow waveforms without focal stenosis.\n\nSOFT TISSUES:\nNo subcutaneous edema, intramuscular collection, or aneurysm/pseudoaneurysm.",
    "impression": "Normal Lower Extremity Combined Vascular Doppler study. No deep vein thrombosis (DVT) and normal peripheral arterial perfusion with intact triphasic waveforms.",
    "recommendation": "Clinical correlation recommended.",
    "id": "lower_limb_venous_arterial_doppler",
    "subCategory": "Vascular & Doppler",
    "sortOrder": 19,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "upper_limb_venous_doppler",
    "name": "Upper Limb Venous Doppler",
    "category": "Ultrasound",
    "examination": "UPPER LIMB VENOUS DOPPLER ULTRASOUND",
    "clinicalInformation": "Arm swelling, pain, catheter-related thrombosis rule-out.",
    "technique": "Gray-scale compression sonography, Color Doppler, and spectral analysis of the upper extremity veins.",
    "comparison": "None available.",
    "findings": "DEEP & SUPERFICIAL VEINS:\nInternal jugular, subclavian, axillary, brachial, radial, and ulnar veins, along with the cephalic and basilic veins, are evaluated.\nAll compressible veins demonstrate complete coaptation under gentle transducer pressure.\nSubclavian and brachiocephalic veins demonstrate normal respiratory phasicity and cardiac pulsatility with complete color filling.\nNo intraluminal thrombus or venous occlusion.",
    "impression": "Normal Upper Extremity Venous Doppler Ultrasound. Widely patent and compressible upper limb veins with no evidence of upper extremity deep or superficial vein thrombosis.",
    "recommendation": "Clinical correlation recommended.",
    "id": "upper_limb_venous_doppler",
    "subCategory": "Vascular & Doppler",
    "sortOrder": 20,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "upper_limb_arterial_doppler",
    "name": "Upper Limb Arterial Doppler",
    "category": "Ultrasound",
    "examination": "UPPER LIMB ARTERIAL DOPPLER ULTRASOUND",
    "clinicalInformation": "Upper limb ischemia, Raynaud phenomenon, vascular access evaluation.",
    "technique": "Color and spectral Doppler ultrasound evaluation of the upper extremity arterial system.",
    "comparison": "None available.",
    "findings": "ARTERIAL TREE:\nSubclavian, axillary, brachial, radial, and ulnar arteries demonstrate normal anatomical course, smooth intima-media complex, and clear lumen.\nNo arterial wall calcification, plaque, aneurysm, or stenosis.\nSpectral Doppler demonstrates normal triphasic arterial flow with sharp systolic peak and preserved reverse flow component.\nPalmar arches and digital arteries show adequate terminal perfusion.",
    "impression": "Normal Upper Extremity Arterial Doppler Ultrasound. Patent arterial vasculature with preserved triphasic flow patterns and no significant stenosis or occlusion.",
    "recommendation": "Clinical correlation recommended.",
    "id": "upper_limb_arterial_doppler",
    "subCategory": "Vascular & Doppler",
    "sortOrder": 21,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  },
  {
    "key": "upper_limb_venous_arterial_doppler",
    "name": "Upper Limb Venous & Arterial Doppler (Combined)",
    "category": "Ultrasound",
    "examination": "UPPER LIMB COMBINED VENOUS AND ARTERIAL DOPPLER",
    "clinicalInformation": "Comprehensive upper extremity vascular evaluation for pain, swelling, or trauma.",
    "technique": "Comprehensive B-mode, Color Doppler, and pulsed-wave spectral Doppler study of the upper extremity arteries and veins.",
    "comparison": "None available.",
    "findings": "VENOUS EVALUATION:\nInternal jugular, subclavian, axillary, brachial, basilic, and cephalic veins are patent, anechoic, and fully compressible without thrombosis.\n\nARTERIAL EVALUATION:\nSubclavian, axillary, brachial, radial, and ulnar arteries exhibit smooth walls and normal triphasic spectral flow waveforms without stenosis.",
    "impression": "Normal Upper Extremity Combined Vascular Doppler study. No venous thrombosis and preserved arterial perfusion throughout the upper limb.",
    "recommendation": "Clinical correlation recommended.",
    "id": "upper_limb_venous_arterial_doppler",
    "subCategory": "Vascular & Doppler",
    "sortOrder": 22,
    "sourceLibrary": "ETU Diagnostic Laboratory"
  }
];

export const findEtuUltrasoundTemplate = (keyOrId) => {
  if (!keyOrId) return null;
  const target = String(keyOrId).trim().toLowerCase();
  return ETU_ULTRASOUND_TEMPLATES.find(
    (t) => String(t.key).toLowerCase() === target || String(t.id).toLowerCase() === target
  ) || null;
};

export const matchEtuUltrasoundTemplateByExamType = (examText = '', sex = '') => {
  const text = String(examText || '').toLowerCase();
  const sexLower = String(sex || '').toLowerCase();
  if (!text) return ETU_ULTRASOUND_TEMPLATES[0];
  if (text.includes('bpp') || text.includes('biophysical')) return findEtuUltrasoundTemplate('obstetric_bpp_us');
  if (text.includes('1st') || text.includes('first') || text.includes('early')) return findEtuUltrasoundTemplate('early_pregnancy_us');
  if (text.includes('obstetric') || text.includes('pregnan') || text.includes('fetal')) return findEtuUltrasoundTemplate('obstetric_us');
  if (text.includes('abdominopelvic')) return findEtuUltrasoundTemplate(sexLower === 'male' ? 'abdominopelvic_us_male' : 'abdominopelvic_us_female');
  if (text.includes('pelvic') && !text.includes('abdom')) return findEtuUltrasoundTemplate(sexLower === 'male' ? 'pelvic_us_male' : 'pelvic_us_female');
  if (text.includes('prostate')) return findEtuUltrasoundTemplate('pelvic_us_male');
  if (text.includes('scrot') || text.includes('testic') || text.includes('inguino')) return findEtuUltrasoundTemplate('scrotal_us');
  if (text.includes('breast')) return findEtuUltrasoundTemplate('breast_us');
  if (text.includes('thyroid') || text.includes('neck')) return findEtuUltrasoundTemplate('neck_thyroid_us');
  if (text.includes('chest') || text.includes('thorac') || text.includes('pleura')) return findEtuUltrasoundTemplate('chest_us');
  if (text.includes('knee') || text.includes('musculo') || text.includes('msk')) return findEtuUltrasoundTemplate('knee_us');
  if (text.includes('transfontanel') || text.includes('neuroson') || text.includes('infant')) return findEtuUltrasoundTemplate('transfontanel_us');
  if (text.includes('carotid')) return findEtuUltrasoundTemplate('carotid_doppler_us');
  if (text.includes('renal') && text.includes('doppler')) return findEtuUltrasoundTemplate('renal_doppler_us');
  if (text.includes('upper') && text.includes('venous') && text.includes('arterial')) return findEtuUltrasoundTemplate('upper_limb_venous_arterial_doppler');
  if (text.includes('upper') && text.includes('arterial')) return findEtuUltrasoundTemplate('upper_limb_arterial_doppler');
  if (text.includes('upper') && text.includes('venous')) return findEtuUltrasoundTemplate('upper_limb_venous_doppler');
  if (text.includes('venous') && text.includes('arterial')) return findEtuUltrasoundTemplate('lower_limb_venous_arterial_doppler');
  if (text.includes('arterial')) return findEtuUltrasoundTemplate('lower_limb_arterial_doppler');
  if (text.includes('venous') || text.includes('dvt')) return findEtuUltrasoundTemplate('lower_limb_venous_doppler');
  if (text.includes('doppler')) return findEtuUltrasoundTemplate('carotid_doppler_us');
  if (text.includes('renal') || text.includes('kidney') || text.includes('abdom')) return findEtuUltrasoundTemplate('abdominal_us');
  return ETU_ULTRASOUND_TEMPLATES[0];
};

export default ETU_ULTRASOUND_TEMPLATES;
