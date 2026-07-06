import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import {
  getBackgroundRemoverHealth,
  normalizeBackgroundRemovalFormat,
  processBackgroundRemovalBatch,
  type BackgroundRemovalInput,
} from "../../../services/background-remover"

type RemoveBackgroundRequest = {
  image?: string
  images?: Array<{
    id?: string
    image?: string
    name?: string
  }>
  format?: string
}

const MAX_BATCH_SIZE = 30

const toBatchInput = (body: RemoveBackgroundRequest): BackgroundRemovalInput[] => {
  if (Array.isArray(body.images)) {
    return body.images.map((item, index): BackgroundRemovalInput => {
      if (!item.image) {
        throw new Error(`Файл #${index + 1}: отсутствует поле image.`)
      }

      return {
        id: item.id || `image-${index + 1}`,
        image: item.image,
        name: item.name,
      }
    })
  }

  if (body.image) {
    return [
      {
        id: "image",
        image: body.image,
      },
    ]
  }

  throw new Error("Передайте image или images[] в теле запроса.")
}

export async function GET(_: MedusaRequest, res: MedusaResponse) {
  const health = await getBackgroundRemoverHealth()
  res.json(health)
}

export async function POST(
  req: MedusaRequest<RemoveBackgroundRequest>,
  res: MedusaResponse
) {
  try {
    const format = normalizeBackgroundRemovalFormat(req.body.format)
    const images = toBatchInput(req.body)

    if (!images.length) {
      res.status(400).json({
        success: false,
        error: "Добавьте хотя бы одно изображение.",
      })
      return
    }

    if (images.length > MAX_BATCH_SIZE) {
      res.status(400).json({
        success: false,
        error: `За один запрос можно обработать до ${MAX_BATCH_SIZE} изображений.`,
      })
      return
    }

    const results = await processBackgroundRemovalBatch(images, format)

    if (!Array.isArray(req.body.images)) {
      const [result] = results

      if (!result.success) {
        res.status(422).json({
          success: false,
          error: result.error || "Не удалось удалить фон.",
        })
        return
      }

      res.json({
        success: true,
        resultUrl: result.resultUrl,
      })
      return
    }

    res.json({
      success: results.some((result) => result.success),
      results,
    })
  } catch (error) {
    console.error("[remove-background route] Error:", error)

    res.status(400).json({
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Некорректный запрос удаления фона.",
    })
  }
}
