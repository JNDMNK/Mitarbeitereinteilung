-- Push-Benachrichtigungen und Nachrichten
ALTER TABLE "User" ADD COLUMN "pushMuted" TEXT NOT NULL DEFAULT '';
ALTER TABLE "AppSettings" ADD COLUMN "pushEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "AppSettings" ADD COLUMN "pushTypes" TEXT NOT NULL DEFAULT 'message,assignment,absence,system';
ALTER TABLE "AppSettings" ADD COLUMN "pushDailyHour" INTEGER NOT NULL DEFAULT 18;
ALTER TABLE "AppSettings" ADD COLUMN "vapidPublicKey" TEXT;
ALTER TABLE "AppSettings" ADD COLUMN "vapidPrivateKey" TEXT;
ALTER TABLE "AppSettings" ADD COLUMN "vapidSubject" TEXT;
ALTER TABLE "AppSettings" ADD COLUMN "lastDailyPush" TEXT;
ALTER TABLE "AppSettings" ADD COLUMN "lastDistributionPush" TEXT;

CREATE TABLE "PushSubscription" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "device" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastOkAt" DATETIME,
    "failures" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");
CREATE INDEX "PushSubscription_userId_idx" ON "PushSubscription"("userId");

CREATE TABLE "Message" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "senderId" TEXT,
    "body" TEXT NOT NULL,
    "important" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Message_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "Message_createdAt_idx" ON "Message"("createdAt");

CREATE TABLE "MessageRecipient" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "readAt" DATETIME,
    CONSTRAINT "MessageRecipient_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MessageRecipient_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MessageRecipient_messageId_userId_key" ON "MessageRecipient"("messageId", "userId");
CREATE INDEX "MessageRecipient_userId_readAt_idx" ON "MessageRecipient"("userId", "readAt");

CREATE TABLE "PushAssignmentState" (
    "employeeId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "sig" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    PRIMARY KEY ("employeeId", "date")
);
