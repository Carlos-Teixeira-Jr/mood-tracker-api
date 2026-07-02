/*
  Warnings:

  - A unique constraint covering the columns `[checkinId,routineScheduleId]` on the table `RoutineLog` will be added. If there are existing duplicate values, this will fail.
  - Added the required column `updatedAt` to the `RoutineItem` table without a default value. This is not possible if the table is not empty.

*/
-- DropIndex
DROP INDEX "RoutineLog_checkinId_routineId_key";

-- AlterTable
ALTER TABLE "RoutineItem" ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL;

-- AlterTable
ALTER TABLE "RoutineLog" ADD COLUMN     "routineScheduleId" TEXT;

-- CreateTable
CREATE TABLE "RoutineSchedule" (
    "id" TEXT NOT NULL,
    "routineId" TEXT NOT NULL,
    "time" TEXT NOT NULL,

    CONSTRAINT "RoutineSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RoutineSchedule_routineId_idx" ON "RoutineSchedule"("routineId");

-- CreateIndex
CREATE INDEX "RoutineLog_routineId_idx" ON "RoutineLog"("routineId");

-- CreateIndex
CREATE UNIQUE INDEX "RoutineLog_checkinId_routineScheduleId_key" ON "RoutineLog"("checkinId", "routineScheduleId");

-- AddForeignKey
ALTER TABLE "RoutineSchedule" ADD CONSTRAINT "RoutineSchedule_routineId_fkey" FOREIGN KEY ("routineId") REFERENCES "RoutineItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoutineLog" ADD CONSTRAINT "RoutineLog_routineScheduleId_fkey" FOREIGN KEY ("routineScheduleId") REFERENCES "RoutineSchedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;
