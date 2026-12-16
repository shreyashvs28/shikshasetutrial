/**
 * Seed dataset: fictional Pune coaching classes, courses, students and their journeys.
 * Names, phone numbers, emails and UPI IDs are made up. Emails use the reserved
 * .example domain and example.com, so nothing can ever be delivered to them.
 *
 * Times are relative to when the seed runs: `when(daysAgo, "HH:MM")` in IST.
 */

export type When = { daysAgo: number; time: string }
export const when = (daysAgo: number, time: string): When => ({ daysAgo, time })

// ---------------------------------------------------------------------------
// Classes
// ---------------------------------------------------------------------------

export type PartnerKey = "vidya" | "prayas" | "shikhar" | "saraswati" | "disha" | "lakshya"

export type PartnerSeed = {
  key: PartnerKey
  slug: string
  name: string
  tagline: string
  description: string
  status: "ACTIVE" | "PENDING"
  /** Terms when the class joined. Later edits are in PRICE_CHANGES. */
  discountBps: number
  commissionBps: number
  couponValidityDays: number
  addressLine: string
  locality: string
  pincode: string
  phone: string
  email: string
  website: string
  establishedYear: number
  joined: When
  verified: When | null
}

export const PARTNERS: PartnerSeed[] = [
  {
    key: "vidya",
    slug: "vidya-academy",
    name: "Vidya Academy",
    tagline: "JEE and MHT-CET coaching in Kothrud since 2009",
    description:
      "Small batches of 30 for Class 11–12 and repeaters, with weekly tests modelled on JEE Main and MHT-CET. Faculty includes former IIT and COEP alumni.",
    status: "ACTIVE",
    discountBps: 1500,
    commissionBps: 800,
    couponValidityDays: 14,
    addressLine: "2nd floor, Shreeji Heights, Paud Road",
    locality: "Kothrud",
    pincode: "411038",
    phone: "+91 20 4120 3301",
    email: "admissions@vidya-academy.example",
    website: "https://vidya-academy.example",
    establishedYear: 2009,
    joined: when(160, "11:00"),
    verified: when(155, "15:30"),
  },
  {
    key: "prayas",
    slug: "prayas-science-institute",
    name: "Prayas Science Institute",
    tagline: "NEET preparation with daily doubt-solving, Aundh",
    description:
      "Two-year integrated and repeater batches for NEET, taught by practising doctors and biology specialists. Daily doubt sessions and a full mock test every Sunday.",
    status: "ACTIVE",
    discountBps: 1200,
    commissionBps: 750,
    couponValidityDays: 21,
    addressLine: "Office 4, Parihar Chowk, ITI Road",
    locality: "Aundh",
    pincode: "411007",
    phone: "+91 20 4120 3302",
    email: "info@prayas-science.example",
    website: "https://prayas-science.example",
    establishedYear: 2012,
    joined: when(150, "10:30"),
    verified: when(146, "12:00"),
  },
  {
    key: "shikhar",
    slug: "shikhar-foundation-classes",
    name: "Shikhar Foundation Classes",
    tagline: "Foundation and Olympiad coaching for Classes 8 to 10, Baner",
    description:
      "Builds the maths and science base early, alongside the school syllabus. Prepares students for NTSE-style and Olympiad exams with small, mixed-ability groups.",
    status: "ACTIVE",
    discountBps: 1000,
    commissionBps: 600,
    couponValidityDays: 14,
    addressLine: "Shop 12, Sai Square, Baner Road",
    locality: "Baner",
    pincode: "411045",
    phone: "+91 20 4120 3303",
    email: "hello@shikhar-classes.example",
    website: "https://shikhar-classes.example",
    establishedYear: 2016,
    joined: when(140, "16:00"),
    verified: when(137, "11:15"),
  },
  {
    key: "saraswati",
    slug: "saraswati-commerce-academy",
    name: "Saraswati Commerce Academy",
    tagline: "Commerce and CA Foundation in Sadashiv Peth",
    description:
      "Accounts, economics and maths for Class 11–12 commerce, plus CA Foundation batches timed to the May and November attempts. Run by practising chartered accountants.",
    status: "ACTIVE",
    discountBps: 1200,
    commissionBps: 700,
    couponValidityDays: 10,
    addressLine: "1184 Sadashiv Peth, near Bhave School",
    locality: "Sadashiv Peth",
    pincode: "411030",
    phone: "+91 20 4120 3304",
    email: "admissions@saraswati-commerce.example",
    website: "https://saraswati-commerce.example",
    establishedYear: 2004,
    joined: when(135, "12:30"),
    verified: when(130, "17:00"),
  },
  {
    key: "disha",
    slug: "disha-competitive-academy",
    name: "Disha Competitive Academy",
    tagline: "MPSC and UPSC preparation on FC Road",
    description:
      "Classroom and hybrid programmes for MPSC Rajyaseva and UPSC Civil Services, with answer-writing practice, a current-affairs library and weekend mock interviews.",
    status: "ACTIVE",
    discountBps: 1000,
    commissionBps: 800,
    couponValidityDays: 21,
    addressLine: "3rd floor, Laxmi Chambers, FC Road",
    locality: "Shivajinagar",
    pincode: "411005",
    phone: "+91 20 4120 3305",
    email: "contact@disha-academy.example",
    website: "https://disha-academy.example",
    establishedYear: 2011,
    joined: when(130, "10:00"),
    verified: when(126, "14:45"),
  },
  {
    // Still being onboarded: listed for admin review, not yet accepting coupons.
    key: "lakshya",
    slug: "lakshya-classes",
    name: "Lakshya Classes",
    tagline: "Class 12 boards and CUET crash courses, Wakad",
    description:
      "Board-exam revision for Class 12 science and short CUET UG crash courses for students in Wakad, Hinjewadi and Pimple Saudagar.",
    status: "PENDING",
    discountBps: 1500,
    commissionBps: 900,
    couponValidityDays: 14,
    addressLine: "Office 207, Kalpak Plaza, Datta Mandir Road",
    locality: "Wakad",
    pincode: "411057",
    phone: "+91 20 4120 3306",
    email: "admin@lakshya-classes.example",
    website: "https://lakshya-classes.example",
    establishedYear: 2019,
    joined: when(6, "13:00"),
    verified: null,
  },
]

// ---------------------------------------------------------------------------
// Courses (15)
// ---------------------------------------------------------------------------

type ExamTrack =
  | "JEE"
  | "NEET"
  | "MHT_CET"
  | "FOUNDATION"
  | "OLYMPIAD"
  | "BOARDS"
  | "CA"
  | "CUET"
  | "UPSC"
  | "MPSC"

export type CourseSeed = {
  partner: PartnerKey
  slug: string
  title: string
  description: string
  examTrack: ExamTrack
  mode: "CLASSROOM" | "ONLINE" | "HYBRID"
  durationMonths: number
  /** Fee when the course was listed, in rupees. */
  feeRupees: number
  batchStartsOn: string | null
}

export const COURSES: CourseSeed[] = [
  {
    partner: "vidya",
    slug: "jee-main-mht-cet-2-year",
    title: "JEE Main + MHT-CET Integrated (Class 11–12)",
    description:
      "Two-year programme covering the full JEE Main and MHT-CET syllabus alongside HSC boards.",
    examTrack: "JEE",
    mode: "CLASSROOM",
    durationMonths: 24,
    feeRupees: 185_000,
    batchStartsOn: "2027-04-05",
  },
  {
    partner: "vidya",
    slug: "jee-advanced-crash-2027",
    title: "JEE Advanced Crash Course 2027",
    description:
      "Four months of advanced problem solving and full-length tests for repeaters and Class 12.",
    examTrack: "JEE",
    mode: "CLASSROOM",
    durationMonths: 4,
    feeRupees: 45_000,
    batchStartsOn: "2026-09-14",
  },
  {
    partner: "vidya",
    slug: "mht-cet-pcm-1-year",
    title: "MHT-CET PCM One-Year Programme",
    description:
      "Class 12 programme focused on MHT-CET physics, chemistry and maths, with weekly CET-pattern tests.",
    examTrack: "MHT_CET",
    mode: "HYBRID",
    durationMonths: 12,
    feeRupees: 68_000,
    batchStartsOn: "2026-06-15",
  },
  {
    partner: "prayas",
    slug: "neet-2-year-integrated",
    title: "NEET Two-Year Integrated (Class 11–12)",
    description: "Biology, chemistry and physics for NEET with HSC board preparation built in.",
    examTrack: "NEET",
    mode: "CLASSROOM",
    durationMonths: 24,
    feeRupees: 165_000,
    batchStartsOn: "2027-04-12",
  },
  {
    partner: "prayas",
    slug: "neet-repeater-batch-2027",
    title: "NEET Repeater Batch 2027",
    description:
      "Eleven-month intensive batch for repeat NEET attempts, with daily practice and weekly ranking tests.",
    examTrack: "NEET",
    mode: "CLASSROOM",
    durationMonths: 11,
    feeRupees: 120_000,
    batchStartsOn: "2026-07-01",
  },
  {
    partner: "prayas",
    slug: "neet-online-test-series",
    title: "NEET Online Test Series",
    description:
      "24 full-length online mocks with detailed solutions and an all-India rank estimate.",
    examTrack: "NEET",
    mode: "ONLINE",
    durationMonths: 6,
    feeRupees: 12_000,
    batchStartsOn: null,
  },
  {
    partner: "shikhar",
    slug: "class-9-foundation",
    title: "Class 9 Foundation: Science and Maths",
    description: "Concept-first science and maths for Class 9, aligned to CBSE and SSC syllabi.",
    examTrack: "FOUNDATION",
    mode: "CLASSROOM",
    durationMonths: 10,
    feeRupees: 48_000,
    batchStartsOn: "2026-06-08",
  },
  {
    partner: "shikhar",
    slug: "class-10-boards-olympiad",
    title: "Class 10 Boards + Olympiad",
    description:
      "Board-exam preparation with an Olympiad track for students who want more challenge.",
    examTrack: "BOARDS",
    mode: "CLASSROOM",
    durationMonths: 10,
    feeRupees: 52_000,
    batchStartsOn: "2026-06-08",
  },
  {
    partner: "shikhar",
    slug: "class-8-olympiad-foundation",
    title: "Class 8 Olympiad Foundation",
    description: "Weekend classroom sessions plus online practice for maths and science Olympiads.",
    examTrack: "OLYMPIAD",
    mode: "HYBRID",
    durationMonths: 8,
    feeRupees: 32_000,
    batchStartsOn: "2026-07-04",
  },
  {
    partner: "saraswati",
    slug: "ca-foundation-may-2027",
    title: "CA Foundation (May 2027 attempt)",
    description:
      "Accounting, business laws, quantitative aptitude and economics for the May 2027 attempt.",
    examTrack: "CA",
    mode: "CLASSROOM",
    durationMonths: 7,
    feeRupees: 38_000,
    batchStartsOn: "2026-10-05",
  },
  {
    partner: "saraswati",
    slug: "commerce-11-12",
    title: "Class 11–12 Commerce: Accounts, Economics, Maths",
    description:
      "Two-year commerce programme for HSC boards with CA Foundation basics in Class 12.",
    examTrack: "BOARDS",
    mode: "CLASSROOM",
    durationMonths: 22,
    feeRupees: 62_000,
    batchStartsOn: "2026-06-15",
  },
  {
    partner: "disha",
    slug: "mpsc-rajyaseva",
    title: "MPSC Rajyaseva Prelims + Mains",
    description: "Year-long programme for the state civil services exam, in Marathi and English.",
    examTrack: "MPSC",
    mode: "CLASSROOM",
    durationMonths: 12,
    feeRupees: 95_000,
    batchStartsOn: "2026-11-02",
  },
  {
    partner: "disha",
    slug: "upsc-gs-foundation",
    title: "UPSC GS Foundation with CSAT",
    description:
      "General studies foundation for UPSC Civil Services, with weekly answer-writing reviews.",
    examTrack: "UPSC",
    mode: "HYBRID",
    durationMonths: 12,
    feeRupees: 110_000,
    batchStartsOn: "2026-08-17",
  },
  {
    partner: "lakshya",
    slug: "cuet-ug-crash-course",
    title: "CUET UG Crash Course",
    description: "Three-month crash course for CUET UG domain subjects and the general test.",
    examTrack: "CUET",
    mode: "CLASSROOM",
    durationMonths: 3,
    feeRupees: 22_000,
    batchStartsOn: "2027-02-01",
  },
  {
    partner: "lakshya",
    slug: "class-12-science-boards",
    title: "Class 12 Science Boards (PCMB)",
    description: "Board-focused revision for physics, chemistry, maths and biology.",
    examTrack: "BOARDS",
    mode: "CLASSROOM",
    durationMonths: 10,
    feeRupees: 58_000,
    batchStartsOn: "2027-01-04",
  },
]

/** "partner/slug", used to refer to courses below. */
export type CourseRef = `${PartnerKey}/${string}`

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

export type StaffSeed = {
  key: string
  partner: PartnerKey
  role: "OWNER" | "STAFF"
  name: string
  email: string
}

export const STAFF: StaffSeed[] = [
  {
    key: "vidya-owner",
    partner: "vidya",
    role: "OWNER",
    name: "Prakash Joshi",
    email: "prakash.joshi@vidya-academy.example",
  },
  {
    key: "vidya-desk",
    partner: "vidya",
    role: "STAFF",
    name: "Pooja Shinde",
    email: "frontdesk@vidya-academy.example",
  },
  {
    key: "prayas-owner",
    partner: "prayas",
    role: "OWNER",
    name: "Dr. Snehal Kulkarni",
    email: "snehal.kulkarni@prayas-science.example",
  },
  {
    key: "prayas-desk",
    partner: "prayas",
    role: "STAFF",
    name: "Ganesh More",
    email: "desk@prayas-science.example",
  },
  {
    key: "shikhar-owner",
    partner: "shikhar",
    role: "OWNER",
    name: "Amit Deshpande",
    email: "amit@shikhar-classes.example",
  },
  {
    key: "saraswati-owner",
    partner: "saraswati",
    role: "OWNER",
    name: "Vaishali Gokhale",
    email: "vaishali.gokhale@saraswati-commerce.example",
  },
  {
    key: "disha-owner",
    partner: "disha",
    role: "OWNER",
    name: "Sachin Pawar",
    email: "sachin.pawar@disha-academy.example",
  },
  {
    key: "lakshya-owner",
    partner: "lakshya",
    role: "OWNER",
    name: "Rahul Nimbalkar",
    email: "rahul@lakshya-classes.example",
  },
]

export type StudentKey =
  | "aarav"
  | "diya"
  | "ishaan"
  | "ananya"
  | "rohan"
  | "sneha"
  | "kabir"
  | "tanvi"
  | "vihaan"
  | "meera"
  | "arjun"
  | "riya"
  | "aditya"
  | "pooja"
  | "sahil"
  | "isha"
  | "om"
  | "aisha"
  | "nikhil"
  | "kavya"

export type StudentSeed = {
  key: StudentKey
  name: string
  phone: string
  dateOfBirth: string
  locality: string
  currentStudy: string
  targetExam: ExamTrack
  signedUp: When
  /** Joined through this student's referral link. */
  referredBy?: StudentKey
  /** Turned on the referral leaderboard. */
  leaderboardOptIn?: true
}

export const STUDENTS: StudentSeed[] = [
  {
    key: "aarav",
    name: "Aarav Kulkarni",
    phone: "+919822010101",
    dateOfBirth: "2007-03-14",
    locality: "Kothrud",
    currentStudy: "JEE 2027 repeater",
    targetExam: "JEE",
    signedUp: when(120, "19:40"),
    leaderboardOptIn: true,
  },
  {
    key: "diya",
    name: "Diya Deshpande",
    phone: "+919822010102",
    dateOfBirth: "2008-01-22",
    locality: "Aundh",
    currentStudy: "NEET 2027 repeater",
    targetExam: "NEET",
    signedUp: when(110, "21:05"),
    leaderboardOptIn: true,
  },
  {
    key: "ishaan",
    name: "Ishaan Joshi",
    phone: "+919822010103",
    dateOfBirth: "2009-08-05",
    locality: "Baner",
    currentStudy: "Class 12 Science",
    targetExam: "MHT_CET",
    signedUp: when(40, "18:20"),
  },
  {
    key: "ananya",
    name: "Ananya Patil",
    phone: "+919822010104",
    dateOfBirth: "2010-02-11",
    locality: "Sadashiv Peth",
    currentStudy: "Class 11 Commerce",
    targetExam: "CA",
    signedUp: when(35, "17:45"),
  },
  {
    key: "rohan",
    name: "Rohan Mehta",
    phone: "+919822010105",
    dateOfBirth: "2010-05-30",
    locality: "Karve Nagar",
    currentStudy: "Class 11 Science",
    targetExam: "JEE",
    signedUp: when(95, "20:10"),
    referredBy: "aarav",
  },
  {
    key: "sneha",
    name: "Sneha Iyer",
    phone: "+919822010106",
    dateOfBirth: "2010-09-18",
    locality: "Aundh",
    currentStudy: "Class 11 Science",
    targetExam: "NEET",
    signedUp: when(80, "19:00"),
    referredBy: "aarav",
  },
  {
    key: "kabir",
    name: "Kabir Shaikh",
    phone: "+919822010107",
    dateOfBirth: "2003-06-02",
    locality: "Shivajinagar",
    currentStudy: "BA graduate, preparing for MPSC",
    targetExam: "MPSC",
    signedUp: when(100, "22:15"),
    referredBy: "aarav",
  },
  {
    key: "tanvi",
    name: "Tanvi Bhosale",
    phone: "+919822010108",
    dateOfBirth: "2009-04-27",
    locality: "Kothrud",
    currentStudy: "Class 12 Science",
    targetExam: "MHT_CET",
    signedUp: when(30, "18:30"),
    referredBy: "aarav",
  },
  {
    key: "vihaan",
    name: "Vihaan Gaikwad",
    phone: "+919822010109",
    dateOfBirth: "2010-11-03",
    locality: "Warje",
    currentStudy: "Class 11 Science",
    targetExam: "JEE",
    signedUp: when(6, "20:45"),
    referredBy: "aarav",
  },
  {
    key: "meera",
    name: "Meera Nair",
    phone: "+919822010110",
    dateOfBirth: "2007-12-09",
    locality: "Baner",
    currentStudy: "Class 12 Science (repeat attempt)",
    targetExam: "JEE",
    signedUp: when(50, "16:10"),
    referredBy: "aarav",
  },
  {
    key: "arjun",
    name: "Arjun Pawar",
    phone: "+919822010111",
    dateOfBirth: "2008-07-15",
    locality: "Sadashiv Peth",
    currentStudy: "BCom first year",
    targetExam: "CA",
    signedUp: when(60, "19:25"),
    referredBy: "diya",
  },
  {
    key: "riya",
    name: "Riya Chavan",
    phone: "+919822010112",
    dateOfBirth: "2008-03-03",
    locality: "Pashan",
    currentStudy: "NEET 2027 repeater",
    targetExam: "NEET",
    signedUp: when(45, "21:30"),
    referredBy: "diya",
  },
  {
    key: "aditya",
    name: "Aditya Shinde",
    phone: "+919822010113",
    dateOfBirth: "2012-01-19",
    locality: "Baner",
    currentStudy: "Class 9",
    targetExam: "FOUNDATION",
    signedUp: when(45, "19:50"),
  },
  {
    key: "pooja",
    name: "Pooja Kadam",
    phone: "+919822010114",
    dateOfBirth: "2004-10-12",
    locality: "Hadapsar",
    currentStudy: "BSc graduate, preparing for UPSC",
    targetExam: "UPSC",
    signedUp: when(90, "11:20"),
    referredBy: "kabir",
  },
  {
    key: "sahil",
    name: "Sahil Jadhav",
    phone: "+919822010115",
    dateOfBirth: "2002-02-25",
    locality: "Kharadi",
    currentStudy: "Working professional, preparing for MPSC",
    targetExam: "MPSC",
    signedUp: when(25, "22:40"),
    referredBy: "kabir",
  },
  {
    key: "isha",
    name: "Isha Kulkarni",
    phone: "+919822010116",
    dateOfBirth: "2011-06-21",
    locality: "Kothrud",
    currentStudy: "Class 10",
    targetExam: "BOARDS",
    signedUp: when(75, "18:05"),
  },
  {
    key: "om",
    name: "Om Deshmukh",
    phone: "+919822010117",
    dateOfBirth: "2011-09-09",
    locality: "Wakad",
    currentStudy: "Class 10",
    targetExam: "BOARDS",
    signedUp: when(20, "17:15"),
  },
  {
    key: "aisha",
    name: "Aisha Khan",
    phone: "+919822010118",
    dateOfBirth: "2009-12-01",
    locality: "Camp",
    currentStudy: "Class 11 Commerce",
    targetExam: "CA",
    signedUp: when(28, "20:00"),
    referredBy: "diya",
  },
  {
    key: "nikhil",
    name: "Nikhil More",
    phone: "+919822010119",
    dateOfBirth: "2013-02-14",
    locality: "Bibwewadi",
    currentStudy: "Class 8",
    targetExam: "OLYMPIAD",
    signedUp: when(15, "18:40"),
  },
  {
    key: "kavya",
    name: "Kavya Rao",
    phone: "+919822010120",
    dateOfBirth: "2009-07-07",
    locality: "Viman Nagar",
    currentStudy: "Class 12 Science",
    targetExam: "NEET",
    signedUp: when(26, "21:10"),
  },
]

// ---------------------------------------------------------------------------
// Journeys: every coupon status appears at least once
// ---------------------------------------------------------------------------

/** Who acts: the student themself, a staff key from STAFF, or the admin. */
export type Actor = "student" | "admin" | string

export type JourneyStep =
  | { to: "APPLIED"; at: When; by: Actor; note?: string }
  | { to: "ADMITTED"; at: When; by: Actor; note?: string }
  | { to: "FEE_PAID"; at: When; by: Actor; receipt: string; amountRupees?: number; note?: string }
  | { to: "REJECTED"; at: When; by: Actor; note: string }
  | { to: "CANCELLED"; at: When; by: Actor; note?: string }
  /** Run by the expiry job (SYSTEM) three hours after the coupon expires. */
  | { to: "EXPIRED" }

export type JourneySeed = {
  student: StudentKey
  course: CourseRef
  issued: When
  steps: JourneyStep[]
}

export const JOURNEYS: JourneySeed[] = [
  // FEE_PAID
  {
    student: "aarav",
    course: "vidya/jee-advanced-crash-2027",
    issued: when(72, "11:00"),
    steps: [
      { to: "APPLIED", at: when(70, "17:30"), by: "vidya-desk" },
      { to: "ADMITTED", at: when(70, "17:45"), by: "vidya-desk" },
      { to: "FEE_PAID", at: when(68, "12:10"), by: "vidya-owner", receipt: "VA/2026/0912" },
    ],
  },
  {
    // Issued before Vidya raised this course's fee, so it keeps the old price.
    student: "rohan",
    course: "vidya/jee-main-mht-cet-2-year",
    issued: when(58, "10:20"),
    steps: [
      { to: "APPLIED", at: when(56, "16:00"), by: "vidya-desk" },
      { to: "ADMITTED", at: when(55, "11:00"), by: "vidya-owner" },
      { to: "FEE_PAID", at: when(52, "13:40"), by: "vidya-owner", receipt: "VA/2026/1047" },
    ],
  },
  {
    student: "sneha",
    course: "prayas/neet-2-year-integrated",
    issued: when(50, "18:05"),
    steps: [
      { to: "APPLIED", at: when(47, "10:30"), by: "prayas-desk" },
      { to: "ADMITTED", at: when(46, "15:00"), by: "prayas-owner" },
      { to: "FEE_PAID", at: when(42, "12:00"), by: "prayas-owner", receipt: "PSI-26-0318" },
    ],
  },
  {
    student: "kabir",
    course: "disha/mpsc-rajyaseva",
    issued: when(18, "09:45"),
    steps: [
      { to: "APPLIED", at: when(16, "11:15"), by: "disha-owner" },
      { to: "ADMITTED", at: when(14, "12:00"), by: "disha-owner" },
      {
        to: "FEE_PAID",
        at: when(8, "17:20"),
        by: "disha-owner",
        receipt: "DCA/MPSC/221",
        amountRupees: 85_000,
        note: "Rs 500 study-material deposit waived; student already has the printed notes.",
      },
    ],
  },
  {
    student: "diya",
    course: "prayas/neet-repeater-batch-2027",
    issued: when(64, "11:30"),
    steps: [
      { to: "APPLIED", at: when(63, "10:00"), by: "prayas-desk" },
      { to: "ADMITTED", at: when(63, "10:20"), by: "prayas-owner" },
      { to: "FEE_PAID", at: when(61, "16:45"), by: "prayas-owner", receipt: "PSI-26-0271" },
    ],
  },
  {
    student: "arjun",
    course: "saraswati/ca-foundation-may-2027",
    issued: when(36, "15:00"),
    steps: [
      { to: "APPLIED", at: when(34, "12:30"), by: "saraswati-owner" },
      { to: "ADMITTED", at: when(33, "17:00"), by: "saraswati-owner" },
      { to: "FEE_PAID", at: when(28, "11:10"), by: "saraswati-owner", receipt: "SCA-CAF-0416" },
    ],
  },
  {
    student: "pooja",
    course: "disha/upsc-gs-foundation",
    issued: when(82, "10:30"),
    steps: [
      { to: "APPLIED", at: when(80, "12:00"), by: "disha-owner" },
      { to: "ADMITTED", at: when(79, "11:00"), by: "disha-owner" },
      { to: "FEE_PAID", at: when(75, "15:30"), by: "disha-owner", receipt: "DCA/UPSC/118" },
    ],
  },
  {
    student: "isha",
    course: "shikhar/class-10-boards-olympiad",
    issued: when(74, "17:30"),
    steps: [
      { to: "APPLIED", at: when(72, "11:00"), by: "shikhar-owner" },
      { to: "ADMITTED", at: when(72, "11:30"), by: "shikhar-owner" },
      { to: "FEE_PAID", at: when(70, "10:45"), by: "shikhar-owner", receipt: "SFC-2627-044" },
    ],
  },

  // ADMITTED
  {
    student: "tanvi",
    course: "vidya/mht-cet-pcm-1-year",
    issued: when(12, "16:40"),
    steps: [
      { to: "APPLIED", at: when(10, "10:05"), by: "vidya-desk" },
      { to: "ADMITTED", at: when(9, "18:30"), by: "vidya-owner" },
    ],
  },
  {
    student: "ananya",
    course: "saraswati/commerce-11-12",
    issued: when(15, "10:00"),
    steps: [
      { to: "APPLIED", at: when(13, "16:10"), by: "saraswati-owner" },
      { to: "ADMITTED", at: when(11, "12:45"), by: "saraswati-owner" },
    ],
  },
  {
    // Admitted more than 21 days ago with no fee recorded: an automatic fraud-queue flag.
    student: "sahil",
    course: "disha/mpsc-rajyaseva",
    issued: when(27, "13:00"),
    steps: [
      { to: "APPLIED", at: when(26, "18:30"), by: "disha-owner" },
      { to: "ADMITTED", at: when(23, "10:15"), by: "disha-owner" },
    ],
  },

  // APPLIED
  {
    student: "ishaan",
    course: "vidya/mht-cet-pcm-1-year",
    issued: when(6, "17:00"),
    steps: [{ to: "APPLIED", at: when(4, "11:20"), by: "vidya-desk" }],
  },
  {
    // Waiting on the class for 9 days: triggers a reminder to the class.
    student: "nikhil",
    course: "shikhar/class-8-olympiad-foundation",
    issued: when(11, "16:00"),
    steps: [{ to: "APPLIED", at: when(9, "17:45"), by: "shikhar-owner" }],
  },

  // COUPON_ISSUED
  {
    student: "vihaan",
    course: "vidya/jee-main-mht-cet-2-year",
    issued: when(3, "19:15"),
    steps: [],
  },
  {
    // Expires about a day after the seed runs.
    student: "kavya",
    course: "prayas/neet-online-test-series",
    issued: when(20, "18:00"),
    steps: [],
  },

  // EXPIRED, then re-issued (allowed: the old coupon is no longer active)
  {
    student: "aditya",
    course: "shikhar/class-9-foundation",
    issued: when(40, "18:20"),
    steps: [{ to: "EXPIRED" }],
  },
  { student: "aditya", course: "shikhar/class-9-foundation", issued: when(2, "20:10"), steps: [] },
  {
    student: "meera",
    course: "vidya/jee-advanced-crash-2027",
    issued: when(40, "12:00"),
    steps: [{ to: "EXPIRED" }],
  },

  // REJECTED
  {
    student: "riya",
    course: "prayas/neet-repeater-batch-2027",
    issued: when(30, "10:10"),
    steps: [
      { to: "APPLIED", at: when(28, "15:30"), by: "prayas-desk" },
      {
        to: "REJECTED",
        at: when(27, "12:00"),
        by: "prayas-owner",
        note: "The repeater batch is full this term. We offered a seat in the January batch and the student declined.",
      },
    ],
  },

  // CANCELLED: by the student, by the class, and by an admin
  {
    student: "om",
    course: "shikhar/class-10-boards-olympiad",
    issued: when(18, "19:00"),
    steps: [
      {
        to: "CANCELLED",
        at: when(15, "21:10"),
        by: "student",
        note: "Joined my school's in-house coaching instead.",
      },
    ],
  },
  {
    student: "aisha",
    course: "saraswati/commerce-11-12",
    issued: when(26, "11:00"),
    steps: [
      { to: "APPLIED", at: when(24, "13:00"), by: "saraswati-owner" },
      { to: "ADMITTED", at: when(22, "16:00"), by: "saraswati-owner" },
      {
        to: "CANCELLED",
        at: when(12, "12:30"),
        by: "saraswati-owner",
        note: "Student withdrew before paying the first instalment.",
      },
    ],
  },
  {
    student: "diya",
    course: "prayas/neet-online-test-series",
    issued: when(62, "12:00"),
    steps: [
      {
        to: "CANCELLED",
        at: when(61, "18:00"),
        by: "admin",
        note: "Raised by mistake. The repeater batch Diya joined already includes this test series.",
      },
    ],
  },
]

// ---------------------------------------------------------------------------
// Price and terms changes (applied in time order between coupon issues)
// ---------------------------------------------------------------------------

/** Made by the admin; each one is also in the admin audit log, with its reason. */
export type PriceChangeSeed =
  | { at: When; course: CourseRef; feeRupees: number; reason: string }
  | { at: When; partner: PartnerKey; discountBps: number; reason: string }

export const PRICE_CHANGES: PriceChangeSeed[] = [
  {
    at: when(25, "09:00"),
    course: "vidya/jee-main-mht-cet-2-year",
    feeRupees: 195_000,
    reason: "Vidya's new fee for the 2027 batch, from their updated fee sheet.",
  },
  {
    at: when(21, "10:00"),
    partner: "prayas",
    discountBps: 1000,
    reason: "Prayas asked to lower its ClassRefer discount from 12% to 10% for the new term.",
  },
]

// ---------------------------------------------------------------------------
// Referral review and wallet payouts
// ---------------------------------------------------------------------------

export const VOIDED_REFERRALS: { referee: StudentKey; at: When; reason: string }[] = [
  {
    referee: "aisha",
    at: when(20, "15:00"),
    reason:
      "Voided after review: the student had enquired at the class directly before using this referral code.",
  },
]

/**
 * Every student signs in on their own device, except these: the second student signed
 * in on the first one's phone, so the fraud queue flags the referral between them and
 * the referrer's reward stays on hold until an admin checks it.
 */
export const SHARED_DEVICES: { student: StudentKey; usesDeviceOf: StudentKey; at: When }[] = [
  { student: "pooja", usesDeviceOf: "kabir", at: when(90, "11:25") },
]

/**
 * Email settings students changed. Kavya turned reminders off, so her expiry reminder
 * shows in the app but wasn't emailed.
 */
export const EMAIL_OPT_OUTS: {
  student: StudentKey
  category: "COUPON_UPDATES" | "REMINDERS" | "REWARDS"
  at: When
}[] = [{ student: "kavya", category: "REMINDERS", at: when(5, "21:00") }]

/** Whose latest notification email the provider kept refusing (a failed email to retry). */
export const FAILED_EMAIL_STUDENT: StudentKey = "sahil"

export type PayoutSeed = {
  student: StudentKey
  amountRupees: number
  upiId: string
  requested: When
  review?:
    { status: "PAID"; at: When; reference: string } | { status: "REJECTED"; at: When; note: string }
}

export const PAYOUTS: PayoutSeed[] = [
  {
    student: "kabir",
    amountRupees: 1000,
    upiId: "kabir.shaikh@example",
    requested: when(55, "20:10"),
    review: {
      status: "REJECTED",
      at: when(54, "11:30"),
      note: "The UPI ID did not match the account holder's name. Please check it and request again.",
    },
  },
  {
    student: "aarav",
    amountRupees: 1000,
    upiId: "aarav.kulkarni@example",
    requested: when(30, "21:00"),
    review: { status: "PAID", at: when(29, "12:15"), reference: "629817364510" },
  },
  // Waiting in the admin payout queue.
  {
    student: "diya",
    amountRupees: 1000,
    upiId: "diya.deshpande@example",
    requested: when(2, "19:30"),
  },
  // Kabir asked again, this time with Diya's UPI ID: the fraud queue flags the shared ID.
  {
    student: "kabir",
    amountRupees: 1000,
    upiId: "diya.deshpande@example",
    requested: when(1, "09:40"),
  },
]

// ---------------------------------------------------------------------------
// Fraud queue: a flag raised by hand (automatic ones come from the same checks the app
// runs, at the end of the seed)
// ---------------------------------------------------------------------------

export const MANUAL_FLAGS: { partner: PartnerKey; raised: When; summary: string }[] = [
  {
    partner: "disha",
    raised: when(1, "12:30"),
    summary:
      "Sahil says Disha asked for Rs 2,500 extra as a registration fee. Check whether other ClassRefer students at Disha were charged it.",
  },
]

// ---------------------------------------------------------------------------
// Problem reports ("disputes"). Each refers to the journey above with the same
// student and course.
// ---------------------------------------------------------------------------

export type DisputeSeed = {
  student: StudentKey
  course: CourseRef
  category: "COUPON_NOT_ACCEPTED" | "WRONG_FEE" | "WRONG_STATUS" | "OTHER"
  reported: When
  message: string
  closed?: { outcome: "RESOLVED" | "DISMISSED"; at: When; reply: string }
}

export const DISPUTES: DisputeSeed[] = [
  // Open, waiting in the admin queue.
  {
    student: "sahil",
    course: "disha/mpsc-rajyaseva",
    category: "WRONG_FEE",
    reported: when(2, "19:40"),
    message:
      "The office asked me for Rs 2,500 more as a registration fee, on top of the coupon fee, before they would give me the batch timetable. The coupon page doesn't mention any registration fee.",
  },
  {
    student: "nikhil",
    course: "shikhar/class-8-olympiad-foundation",
    category: "WRONG_STATUS",
    reported: when(1, "11:15"),
    message:
      "Shikhar verified my coupon more than a week ago and said they would confirm the admission in two days. It still shows Applied and nobody answers the phone.",
  },
  // Closed with a reply.
  {
    student: "riya",
    course: "prayas/neet-repeater-batch-2027",
    category: "OTHER",
    reported: when(26, "18:30"),
    message:
      "Prayas said the repeater batch was full, but a friend who walked in the next day without a coupon got a seat. Was the coupon the reason I was turned down?",
    closed: {
      outcome: "RESOLVED",
      at: when(24, "12:00"),
      reply:
        "We spoke to Prayas. Your friend's seat came from a withdrawal that happened after your application, not from the coupon. Prayas will hold the first seat in the January repeater batch for you at the same discount. Call their front desk to take it.",
    },
  },
]
