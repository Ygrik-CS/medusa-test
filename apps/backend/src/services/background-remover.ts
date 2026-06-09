import { spawn } from "node:child_process"
import crypto from "node:crypto"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import sharp from "sharp"

export type BackgroundRemovalFormat = "webp" | "png" | "jpeg"

export type BackgroundRemovalInput = {
  id: string
  image: string
  name?: string
}

export type BackgroundRemovalResult = {
  id: string
  success: boolean
  resultUrl?: string
  error?: string
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const DEFAULT_CONCURRENCY = 2
const SUPPORTED_FORMATS = new Set<BackgroundRemovalFormat>([
  "webp",
  "png",
  "jpeg",
])

const getConcurrency = () => {
  const value = Number(process.env.BACKGROUND_REMOVER_CONCURRENCY)

  if (!Number.isFinite(value) || value < 1) {
    return DEFAULT_CONCURRENCY
  }

  return Math.min(Math.floor(value), 4)
}

export const normalizeBackgroundRemovalFormat = (
  format: unknown
): BackgroundRemovalFormat => {
  if (typeof format !== "string") {
    return "webp"
  }

  const normalized = format.toLowerCase()

  if (SUPPORTED_FORMATS.has(normalized as BackgroundRemovalFormat)) {
    return normalized as BackgroundRemovalFormat
  }

  return "webp"
}

const parseBase64Image = (image: string) => {
  const trimmedImage = image.trim()
  const dataUrlMatch = trimmedImage.match(/^data:(image\/[\w+.-]+);base64,(.+)$/)
  const base64 = dataUrlMatch?.[2] ?? trimmedImage
  const buffer = Buffer.from(base64, "base64")

  if (!buffer.length) {
    throw new Error("Пустое изображение.")
  }

  if (buffer.byteLength > MAX_IMAGE_BYTES) {
    throw new Error("Изображение больше 10 МБ.")
  }

  return buffer
}

const runCommand = (command: string, args: string[]) => {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    })

    let stderr = ""

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString()
    })

    child.on("error", (error) => {
      if ("code" in error && error.code === "ENOENT") {
        reject(
          new Error(
            "Локальный rembg CLI не найден. Установите rembg и убедитесь, что команда доступна в PATH."
          )
        )
        return
      }

      reject(error)
    })

    child.on("close", (code) => {
      if (code === 0) {
        resolve()
        return
      }

      reject(
        new Error(stderr.trim() || `rembg завершился с кодом ${code ?? "?"}.`)
      )
    })
  })
}

const optimizeImage = async (buffer: Buffer, format: BackgroundRemovalFormat) => {
  const pipeline = sharp(buffer, { failOn: "none" }).rotate().ensureAlpha()

  if (format === "png") {
    return pipeline.png({ compressionLevel: 9, effort: 8 }).toBuffer()
  }

  if (format === "jpeg") {
    return pipeline
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 92, mozjpeg: true })
      .toBuffer()
  }

  return pipeline.webp({ quality: 92, effort: 5 }).toBuffer()
}

const getMimeType = (format: BackgroundRemovalFormat) => {
  return format === "jpeg" ? "image/jpeg" : `image/${format}`
}

const processOne = async (
  input: BackgroundRemovalInput,
  format: BackgroundRemovalFormat
): Promise<BackgroundRemovalResult> => {
  const tempDir = path.join(
    os.tmpdir(),
    `medusa-bg-remover-${crypto.randomUUID()}`
  )
  const inputPath = path.join(tempDir, "source")
  const transparentPath = path.join(tempDir, "transparent.png")
  const command = process.env.REMBG_COMMAND || "rembg"

  try {
    await mkdir(tempDir, { recursive: true })
    await writeFile(inputPath, parseBase64Image(input.image))
    await runCommand(command, ["i", inputPath, transparentPath])

    const transparentBuffer = await readFile(transparentPath)
    const outputBuffer = await optimizeImage(transparentBuffer, format)

    return {
      id: input.id,
      success: true,
      resultUrl: `data:${getMimeType(format)};base64,${outputBuffer.toString(
        "base64"
      )}`,
    }
  } catch (error) {
    return {
      id: input.id,
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Не удалось удалить фон у изображения.",
    }
  } finally {
    await rm(tempDir, { force: true, recursive: true })
  }
}

const mapWithConcurrency = async <Input, Output>(
  items: Input[],
  concurrency: number,
  handler: (item: Input) => Promise<Output>
) => {
  const results: Output[] = new Array(items.length)
  let nextIndex = 0

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (nextIndex < items.length) {
        const currentIndex = nextIndex
        nextIndex += 1
        results[currentIndex] = await handler(items[currentIndex])
      }
    }
  )

  await Promise.all(workers)

  return results
}

export const processBackgroundRemovalBatch = async (
  images: BackgroundRemovalInput[],
  format: BackgroundRemovalFormat
) => {
  return mapWithConcurrency(images, getConcurrency(), (image) =>
    processOne(image, format)
  )
}

export const getBackgroundRemoverHealth = async () => {
  const command = process.env.REMBG_COMMAND || "rembg"

  try {
    await runCommand(command, ["--version"])

    return {
      available: true,
      provider: "rembg-cli",
      command,
    }
  } catch (error) {
    return {
      available: false,
      provider: "rembg-cli",
      command,
      error:
        error instanceof Error
          ? error.message
          : "Не удалось проверить локальный rembg CLI.",
    }
  }
}
