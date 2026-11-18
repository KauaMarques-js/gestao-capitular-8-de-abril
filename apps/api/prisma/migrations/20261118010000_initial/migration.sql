-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Profile" AS ENUM ('ADMIN', 'TREASURER', 'MASTER_COUNCILOR', 'SECRETARY', 'ADVISOR', 'MEMBER');

-- CreateEnum
CREATE TYPE "Activity" AS ENUM ('UNKNOWN', 'ACTIVE', 'INACTIVE', 'AWAY');

-- CreateEnum
CREATE TYPE "Eligibility" AS ENUM ('REVIEW', 'YES', 'NO');

-- CreateEnum
CREATE TYPE "Direction" AS ENUM ('INCOME', 'EXPENSE', 'TRANSFER', 'REVERSAL');

-- CreateEnum
CREATE TYPE "EventStatus" AS ENUM ('PLANNED', 'ACTIVE', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'JUSTIFIED', 'UNRECORDED');

-- CreateTable
CREATE TABLE "Chapter" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "city" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'America/Cuiaba',

    CONSTRAINT "Chapter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "profiles" "Profile"[],
    "memberId" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Member" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "identity" TEXT,
    "uf" TEXT,
    "organization" TEXT,
    "administrativeStatus" TEXT,
    "activity" "Activity" NOT NULL DEFAULT 'UNKNOWN',
    "sourceRole" TEXT,
    "joinedAt" DATE,
    "leftAt" DATE,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberStatusHistory" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "dimension" TEXT NOT NULL,
    "previous" TEXT,
    "next" TEXT NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberEligibility" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "status" "Eligibility" NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "reason" TEXT NOT NULL,
    "actorId" UUID NOT NULL,

    CONSTRAINT "MemberEligibility_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Term" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "ordinal" TEXT NOT NULL,
    "startsAt" DATE NOT NULL,
    "endsAt" DATE,
    "closed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Term_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChapterRole" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "exclusive" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ChapterRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoleAssignment" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "termId" UUID NOT NULL,
    "startsAt" DATE NOT NULL,
    "endsAt" DATE,
    "actorId" UUID NOT NULL,

    CONSTRAINT "RoleAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "available" BOOLEAN NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountOpening" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "evidence" TEXT NOT NULL,
    "actorId" UUID NOT NULL,

    CONSTRAINT "AccountOpening_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Category" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "direction" "Direction" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Event" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "termId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "objective" TEXT,
    "startsAt" DATE NOT NULL,
    "endsAt" DATE,
    "status" "EventStatus" NOT NULL DEFAULT 'PLANNED',
    "revenueTarget" DECIMAL(14,2),

    CONSTRAINT "Event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerTransaction" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "termId" UUID NOT NULL,
    "eventId" UUID,
    "categoryId" UUID,
    "direction" "Direction" NOT NULL,
    "effectiveDate" DATE NOT NULL,
    "competence" DATE,
    "description" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "reversalOf" UUID,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "transactionId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Charge" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "termId" UUID NOT NULL,
    "eventId" UUID,
    "kind" TEXT NOT NULL,
    "competence" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "cancelled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Charge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChargeAdjustment" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "chargeId" UUID NOT NULL,
    "delta" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChargeAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentAllocation" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "chargeId" UUID NOT NULL,
    "transactionId" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "PaymentAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Meeting" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "termId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "category" TEXT NOT NULL,

    CONSTRAINT "Meeting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attendance" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "meetingId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "status" "AttendanceStatus" NOT NULL,
    "reason" TEXT,
    "actorId" UUID NOT NULL,

    CONSTRAINT "Attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "chapterId" UUID NOT NULL,
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" UUID,
    "details" JSONB,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Chapter_number_key" ON "Chapter"("number");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_chapterId_id_key" ON "User"("chapterId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Member_chapterId_name_idx" ON "Member"("chapterId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Member_chapterId_id_key" ON "Member"("chapterId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Member_chapterId_identity_key" ON "Member"("chapterId", "identity");

-- CreateIndex
CREATE INDEX "MemberEligibility_chapterId_memberId_effectiveFrom_idx" ON "MemberEligibility"("chapterId", "memberId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "Term_chapterId_id_key" ON "Term"("chapterId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Term_chapterId_ordinal_key" ON "Term"("chapterId", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "ChapterRole_chapterId_id_key" ON "ChapterRole"("chapterId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ChapterRole_chapterId_name_key" ON "ChapterRole"("chapterId", "name");

-- CreateIndex
CREATE INDEX "RoleAssignment_chapterId_roleId_termId_idx" ON "RoleAssignment"("chapterId", "roleId", "termId");

-- CreateIndex
CREATE UNIQUE INDEX "Account_chapterId_id_key" ON "Account"("chapterId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Account_chapterId_name_key" ON "Account"("chapterId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "AccountOpening_chapterId_accountId_key" ON "AccountOpening"("chapterId", "accountId");

-- CreateIndex
CREATE UNIQUE INDEX "Category_chapterId_id_key" ON "Category"("chapterId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Category_chapterId_name_direction_key" ON "Category"("chapterId", "name", "direction");

-- CreateIndex
CREATE UNIQUE INDEX "Event_chapterId_id_key" ON "Event"("chapterId", "id");

-- CreateIndex
CREATE INDEX "LedgerTransaction_chapterId_effectiveDate_idx" ON "LedgerTransaction"("chapterId", "effectiveDate");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerTransaction_chapterId_id_key" ON "LedgerTransaction"("chapterId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerTransaction_chapterId_idempotencyKey_key" ON "LedgerTransaction"("chapterId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerTransaction_chapterId_reversalOf_key" ON "LedgerTransaction"("chapterId", "reversalOf");

-- CreateIndex
CREATE INDEX "LedgerEntry_chapterId_accountId_idx" ON "LedgerEntry"("chapterId", "accountId");

-- CreateIndex
CREATE INDEX "Charge_chapterId_memberId_competence_idx" ON "Charge"("chapterId", "memberId", "competence");

-- CreateIndex
CREATE UNIQUE INDEX "Charge_chapterId_id_key" ON "Charge"("chapterId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAllocation_chapterId_transactionId_chargeId_key" ON "PaymentAllocation"("chapterId", "transactionId", "chargeId");

-- CreateIndex
CREATE UNIQUE INDEX "Meeting_chapterId_id_key" ON "Meeting"("chapterId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Attendance_chapterId_meetingId_memberId_key" ON "Attendance"("chapterId", "meetingId", "memberId");

-- CreateIndex
CREATE INDEX "AuditLog_chapterId_createdAt_idx" ON "AuditLog"("chapterId", "createdAt");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_chapterId_memberId_fkey" FOREIGN KEY ("chapterId", "memberId") REFERENCES "Member"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberStatusHistory" ADD CONSTRAINT "MemberStatusHistory_chapterId_memberId_fkey" FOREIGN KEY ("chapterId", "memberId") REFERENCES "Member"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberEligibility" ADD CONSTRAINT "MemberEligibility_chapterId_memberId_fkey" FOREIGN KEY ("chapterId", "memberId") REFERENCES "Member"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Term" ADD CONSTRAINT "Term_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChapterRole" ADD CONSTRAINT "ChapterRole_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoleAssignment" ADD CONSTRAINT "RoleAssignment_chapterId_memberId_fkey" FOREIGN KEY ("chapterId", "memberId") REFERENCES "Member"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoleAssignment" ADD CONSTRAINT "RoleAssignment_chapterId_roleId_fkey" FOREIGN KEY ("chapterId", "roleId") REFERENCES "ChapterRole"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoleAssignment" ADD CONSTRAINT "RoleAssignment_chapterId_termId_fkey" FOREIGN KEY ("chapterId", "termId") REFERENCES "Term"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountOpening" ADD CONSTRAINT "AccountOpening_chapterId_accountId_fkey" FOREIGN KEY ("chapterId", "accountId") REFERENCES "Account"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_chapterId_termId_fkey" FOREIGN KEY ("chapterId", "termId") REFERENCES "Term"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerTransaction" ADD CONSTRAINT "LedgerTransaction_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerTransaction" ADD CONSTRAINT "LedgerTransaction_chapterId_termId_fkey" FOREIGN KEY ("chapterId", "termId") REFERENCES "Term"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerTransaction" ADD CONSTRAINT "LedgerTransaction_chapterId_eventId_fkey" FOREIGN KEY ("chapterId", "eventId") REFERENCES "Event"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerTransaction" ADD CONSTRAINT "LedgerTransaction_chapterId_categoryId_fkey" FOREIGN KEY ("chapterId", "categoryId") REFERENCES "Category"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerTransaction" ADD CONSTRAINT "LedgerTransaction_chapterId_reversalOf_fkey" FOREIGN KEY ("chapterId", "reversalOf") REFERENCES "LedgerTransaction"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_chapterId_transactionId_fkey" FOREIGN KEY ("chapterId", "transactionId") REFERENCES "LedgerTransaction"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_chapterId_accountId_fkey" FOREIGN KEY ("chapterId", "accountId") REFERENCES "Account"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_chapterId_memberId_fkey" FOREIGN KEY ("chapterId", "memberId") REFERENCES "Member"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_chapterId_termId_fkey" FOREIGN KEY ("chapterId", "termId") REFERENCES "Term"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_chapterId_eventId_fkey" FOREIGN KEY ("chapterId", "eventId") REFERENCES "Event"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChargeAdjustment" ADD CONSTRAINT "ChargeAdjustment_chapterId_chargeId_fkey" FOREIGN KEY ("chapterId", "chargeId") REFERENCES "Charge"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_chapterId_chargeId_fkey" FOREIGN KEY ("chapterId", "chargeId") REFERENCES "Charge"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_chapterId_transactionId_fkey" FOREIGN KEY ("chapterId", "transactionId") REFERENCES "LedgerTransaction"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_chapterId_termId_fkey" FOREIGN KEY ("chapterId", "termId") REFERENCES "Term"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_chapterId_meetingId_fkey" FOREIGN KEY ("chapterId", "meetingId") REFERENCES "Meeting"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attendance" ADD CONSTRAINT "Attendance_chapterId_memberId_fkey" FOREIGN KEY ("chapterId", "memberId") REFERENCES "Member"("chapterId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Validacao de integridade e isolamento
ALTER TABLE "Charge" ADD CONSTRAINT charge_positive CHECK ("amount" > 0);
ALTER TABLE "LedgerEntry" ADD CONSTRAINT entry_nonzero CHECK ("amount" <> 0);
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT allocation_nonzero CHECK ("amount" <> 0);
ALTER TABLE "MemberEligibility" ADD CONSTRAINT eligibility_dates CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom");
ALTER TABLE "Term" ADD CONSTRAINT term_dates CHECK ("endsAt" IS NULL OR "endsAt" >= "startsAt");
ALTER TABLE "RoleAssignment" ADD CONSTRAINT assignment_dates CHECK ("endsAt" IS NULL OR "endsAt" >= "startsAt");
ALTER TABLE "Event" ADD CONSTRAINT event_dates CHECK ("endsAt" IS NULL OR "endsAt" >= "startsAt");
CREATE UNIQUE INDEX monthly_charge_unique ON "Charge" ("chapterId","memberId","kind","competence") WHERE "kind" = 'MENSALIDADE';
ALTER TABLE "Member" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "Member" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "MemberStatusHistory" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "MemberStatusHistory" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "MemberEligibility" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "MemberEligibility" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "Term" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "Term" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "ChapterRole" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "ChapterRole" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "RoleAssignment" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "RoleAssignment" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "Account" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "Account" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "AccountOpening" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "AccountOpening" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "Category" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "Category" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "Event" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "Event" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "LedgerTransaction" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "LedgerTransaction" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "LedgerEntry" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "LedgerEntry" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "Charge" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "Charge" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "ChargeAdjustment" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "ChargeAdjustment" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "PaymentAllocation" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "PaymentAllocation" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "Meeting" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "Meeting" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "Attendance" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "Attendance" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;
CREATE POLICY chapter_scope ON "AuditLog" TO capitular_app USING ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid) WITH CHECK ("chapterId" = NULLIF(current_setting('app.chapter_id',true),'')::uuid);
REVOKE UPDATE, DELETE ON "LedgerTransaction","LedgerEntry","PaymentAllocation","AccountOpening","AuditLog","MemberStatusHistory","ChargeAdjustment" FROM capitular_app;
REVOKE INSERT, UPDATE, DELETE ON "Chapter" FROM capitular_app;
REVOKE ALL ON "_prisma_migrations" FROM capitular_app;
