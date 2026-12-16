// server/src/middleware/asyncHandler.js
// Layer 2: Wraps sync and async Express route handlers cleanly to forward errors to errorHandler

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve()
      .then(() => fn(req, res, next))
      .catch(next);
  };
}

module.exports = { asyncHandler };
