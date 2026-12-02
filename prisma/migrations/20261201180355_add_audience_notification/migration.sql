/*
  Warnings:

  - Added the required column `audience` to the `notifications` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "NotificationAudience" AS ENUM ('USER', 'ADMIN');

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "audience" "NotificationAudience" NOT NULL;
