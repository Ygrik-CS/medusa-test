import { defineMiddlewares } from "@medusajs/framework/http"

export default defineMiddlewares({
  routes: [
    {
      matcher: "/admin/remove-background",
      bodyParser: {
        sizeLimit: "160mb",
      },
    },
  ],
})
