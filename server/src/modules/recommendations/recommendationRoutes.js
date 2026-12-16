// server/src/modules/recommendations/recommendationRoutes.js
// Layer 2: Personalized study recommendations routes

const express = require("express");
const recommendationService = require("./recommendationService");
const { asyncHandler } = require("../../middleware/asyncHandler");

function createRecommendationRoutes(adapters, authMiddleware) {
  const router = express.Router();
  router.use(authMiddleware.authenticate);

  router.get(
    "/course/:courseId",
    asyncHandler(async (req, res) => {
      const recommendations = await recommendationService.generateRecommendations(
        req.params.courseId,
        req.user,
        adapters.repos
      );
      res.json({ recommendations });
    })
  );

  return router;
}

module.exports = { createRecommendationRoutes };
