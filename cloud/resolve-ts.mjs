// Lets Node run the old server on the modules that moved to lib/server, which
// import each other without extensions as Next and Vitest allow.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (!/^\.\.?\//.test(specifier) || error.code !== "ERR_MODULE_NOT_FOUND") throw error;
      return next(specifier + ".ts", context);
    }
  },
});
