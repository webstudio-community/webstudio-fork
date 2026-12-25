-- Project.marketplaceApprovalStatus lists a project on this instance.
-- A row here also asks to show it to other instances.
CREATE TABLE "MarketplacePublicListing" (
    "projectId" TEXT NOT NULL,
    "status" "MarketplaceApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketplacePublicListing_pkey" PRIMARY KEY ("projectId")
);

ALTER TABLE "MarketplacePublicListing" ADD CONSTRAINT "MarketplacePublicListing_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Sources without a user are followed by everyone.
CREATE TABLE "MarketplaceSource" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "userId" TEXT,
    "origin" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketplaceSource_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MarketplaceSource_userId_origin_key" ON "MarketplaceSource"("userId", "origin");

ALTER TABLE "MarketplaceSource" ADD CONSTRAINT "MarketplaceSource_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A running PostgREST does not see new tables until its schema cache reloads.
NOTIFY pgrst, 'reload schema';
