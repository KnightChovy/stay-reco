-- Expo push token of the phone a session signed in on (PUT /me/push-token). Unique: a phone belongs to the
-- session that registered it last, so an account that signed out on that phone stops getting its pushes.

-- AlterTable
ALTER TABLE "auth_session" ADD COLUMN     "push_token" VARCHAR(255);

-- CreateIndex
CREATE UNIQUE INDEX "auth_session_push_token_key" ON "auth_session"("push_token");
