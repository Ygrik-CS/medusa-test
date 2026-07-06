import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowDownTray,
  CloudArrowUp,
  Sparkles,
  Trash,
  XMark,
} from "@medusajs/icons"
import { defineRouteConfig } from "@medusajs/admin-sdk"


const MAX_FILE_SIZE = 10 * 1024 * 1024
const DOWNLOAD_DELAY_MS = 350

type OutputFormat = "webp" | "png" | "jpeg"

interface FileItem {
  id: string
  file: File
  originalPreview: string
  status: "idle" | "processing" | "success" | "error"
  resultUrl?: string
  errorMessage?: string
}

type ServiceHealth =
  | { status: "checking" }
  | { status: "ready"; command: string }
  | { status: "unavailable"; error: string }

type BatchRemoveBackgroundResponse = {
  success: boolean
  results?: Array<{
    id: string
    success: boolean
    resultUrl?: string
    error?: string
  }>
  error?: string
}


const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()

    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("Не удалось прочитать файл как Base64."))
        return
      }

      resolve(reader.result)
    }

    reader.onerror = () => {
      reject(new Error("Ошибка чтения файла. Попробуйте выбрать его заново."))
    }

    reader.readAsDataURL(file)
  })
}

const formatFileSize = (size: number) => {
  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} КБ`
  }

  return `${(size / (1024 * 1024)).toFixed(1)} МБ`
}

const createFileId = (file: File) => {
  return `${file.name}-${file.size}-${file.lastModified}-${crypto.randomUUID()}`
}

const getOutputFileName = (fileName: string, format: OutputFormat) => {
  const nameWithoutExtension = fileName.replace(/\.[^/.]+$/, "")
  return `${nameWithoutExtension || "image-without-background"}.${format}`
}

const downloadImage = (url: string, fileName: string) => {
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  link.rel = "noopener"
  document.body.appendChild(link)
  link.click()
  link.remove()
}


const statusStyles: Record<FileItem["status"], string> = {
  idle: "bg-neutral-700/60 text-neutral-300 ring-neutral-600",
  processing: "bg-blue-900/40 text-blue-300 ring-blue-700/60",
  success: "bg-emerald-900/40 text-emerald-300 ring-emerald-700/60",
  error: "bg-red-900/40 text-red-300 ring-red-700/60",
}

const statusLabels: Record<FileItem["status"], string> = {
  idle: "В очереди",
  processing: "Обработка",
  success: "Готово",
  error: "Ошибка",
}


type FileCardProps = {
  item: FileItem
  isLocked: boolean
  onRemove: (id: string) => void
  onDownload: (item: FileItem) => void
}

const FileCard = ({
  item,
  isLocked,
  onRemove,
  onDownload,
}: FileCardProps) => {
  const isProcessing = item.status === "processing"
  const hasResult = item.status === "success" && item.resultUrl
  const hasError = item.status === "error"

  return (
    <article
      className={[
        "overflow-hidden rounded-xl border shadow-sm transition-all duration-200",
        hasError
          ? "border-red-800/50 bg-neutral-800/80"
          : "border-neutral-700/60 bg-neutral-800/80",
      ].join(" ")}
    >
      <div className="relative aspect-[4/3] bg-neutral-900/60">
        <img
          src={hasResult ? item.resultUrl : item.originalPreview}
          alt={hasResult ? `Результат ${item.file.name}` : item.file.name}
          className={[
            "h-full w-full object-contain",
            hasResult ? "p-4" : "object-cover",
          ].join(" ")}
          style={
            hasResult
              ? {
                  backgroundColor: "transparent",
                  backgroundImage:
                    "linear-gradient(45deg, #2a2a2a 25%, transparent 25%), linear-gradient(-45deg, #2a2a2a 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2a2a 75%), linear-gradient(-45deg, transparent 75%, #2a2a2a 75%)",
                  backgroundPosition: "0 0, 0 8px, 8px -8px, -8px 0",
                  backgroundSize: "16px 16px",
                }
              : undefined
          }
        />

        {isProcessing ? (
          <div className="absolute inset-0 flex items-center justify-center bg-neutral-900/60 backdrop-blur-[2px]">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-neutral-600 border-t-white" />
          </div>
        ) : null}

        {!isLocked ? (
          <button
            type="button"
            onClick={() => onRemove(item.id)}
            className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-lg bg-neutral-800/80 text-neutral-400 shadow-sm ring-1 ring-neutral-600/60 transition hover:bg-red-900/60 hover:text-red-300 hover:ring-red-700/60"
            aria-label={`Удалить ${item.file.name}`}
          >
            <XMark className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      <div className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-medium text-neutral-100">
              {item.file.name}
            </h3>
            <p className="mt-1 text-xs text-neutral-500">
              {formatFileSize(item.file.size)}
            </p>
          </div>

          <span
            className={[
              "shrink-0 rounded-full px-2 py-1 text-xs font-medium ring-1 ring-inset",
              statusStyles[item.status],
            ].join(" ")}
          >
            {statusLabels[item.status]}
          </span>
        </div>

        {hasError ? (
          <p className="rounded-lg bg-red-900/30 px-3 py-2 text-xs leading-5 text-red-300">
            {item.errorMessage || "Не удалось обработать изображение."}
          </p>
        ) : null}

        {hasResult ? (
          <button
            type="button"
            onClick={() => onDownload(item)}
            className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-white px-3 text-sm font-medium text-neutral-900 transition hover:bg-neutral-200"
          >
            <ArrowDownTray className="h-4 w-4" />
            Скачать
          </button>
        ) : null}
      </div>
    </article>
  )
}


const RemoveBackgroundPage = () => {
  const [files, setFiles] = useState<FileItem[]>([])
  const [format, setFormat] = useState<OutputFormat>("webp")
  const [serviceHealth, setServiceHealth] = useState<ServiceHealth>({
    status: "checking",
  })
  const [isDragging, setIsDragging] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [validationErrors, setValidationErrors] = useState<string[]>([])
  const inputRef = useRef<HTMLInputElement | null>(null)
  const filesRef = useRef<FileItem[]>([])

  const hasFiles = files.length > 0
  const successfulFiles = useMemo(
    () => files.filter((file) => file.status === "success" && file.resultUrl),
    [files]
  )
  const failedCount = files.filter((file) => file.status === "error").length
  const queuedCount = files.filter((file) => file.status === "idle").length

  useEffect(() => {
    filesRef.current = files
  }, [files])

  useEffect(() => {
    return () => {
      filesRef.current.forEach((item) => URL.revokeObjectURL(item.originalPreview))
    }
  }, [])


  useEffect(() => {
    let isMounted = true

    fetch("/admin/remove-background")
      .then((response) => response.json())
      .then((data: { available?: boolean; command?: string; error?: string }) => {
        if (!isMounted) {
          return
        }

        if (data.available) {
          setServiceHealth({
            status: "ready",
            command: data.command || "rembg",
          })
          return
        }

        setServiceHealth({
          status: "unavailable",
          error:
            data.error ||
            "Локальный rembg CLI не найден на сервере.",
        })
      })
      .catch(() => {
        if (isMounted) {
          setServiceHealth({
            status: "unavailable",
            error: "Не удалось проверить endpoint /admin/remove-background.",
          })
        }
      })

    return () => {
      isMounted = false
    }
  }, [])


  const addFiles = useCallback(
    (incomingFiles: FileList | File[]) => {
      if (isProcessing) {
        return
      }

      const nextErrors: string[] = []
      const nextFiles = Array.from(incomingFiles).reduce<FileItem[]>(
        (accepted, file) => {
          if (!file.type.startsWith("image/")) {
            nextErrors.push(`${file.name}: можно загружать только изображения.`)
            return accepted
          }

          if (file.size > MAX_FILE_SIZE) {
            nextErrors.push(`${file.name}: размер больше 10 МБ.`)
            return accepted
          }

          accepted.push({
            id: createFileId(file),
            file,
            originalPreview: URL.createObjectURL(file),
            status: "idle",
          })

          return accepted
        },
        []
      )

      setValidationErrors(nextErrors)

      if (nextFiles.length) {
        setFiles((currentFiles) => [...currentFiles, ...nextFiles])
      }
    },
    [isProcessing]
  )

  const removeFile = (id: string) => {
    setFiles((currentFiles) => {
      const itemToRemove = currentFiles.find((item) => item.id === id)

      if (itemToRemove) {
        URL.revokeObjectURL(itemToRemove.originalPreview)
      }

      return currentFiles.filter((item) => item.id !== id)
    })
  }


  const processAllFiles = async () => {
    if (!files.length || isProcessing || serviceHealth.status === "unavailable") {
      return
    }

    setIsProcessing(true)
    setValidationErrors([])

    const itemsToProcess = [...files]

    setFiles((currentFiles) =>
      currentFiles.map((item) => ({
        ...item,
        status: "processing",
        resultUrl: undefined,
        errorMessage: undefined,
      }))
    )

    try {
      const encodedFiles = await Promise.all(
        itemsToProcess.map(async (item) => ({
          id: item.id,
          name: item.file.name,
          image: await fileToBase64(item.file),
        }))
      )

      const response = await fetch("/admin/remove-background", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          format,
          images: encodedFiles,
        }),
      })

      const data = (await response.json()) as BatchRemoveBackgroundResponse

      if (!response.ok || !data.results) {
        throw new Error(data.error || `Сервер вернул ошибку ${response.status}.`)
      }

      const resultsById = new Map(data.results.map((result) => [result.id, result]))

      setFiles((currentFiles) =>
        currentFiles.map((item) => {
          const result = resultsById.get(item.id)

          if (!result) {
            return {
              ...item,
              status: "error" as const,
              errorMessage: "Backend не вернул результат для файла.",
            }
          }

          if (!result.success || !result.resultUrl) {
            return {
              ...item,
              status: "error" as const,
              resultUrl: undefined,
              errorMessage: result.error || "Не удалось удалить фон.",
            }
          }

          return {
            ...item,
            status: "success" as const,
            resultUrl: result.resultUrl,
            errorMessage: undefined,
          }
        })
      )
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Неизвестная ошибка обработки."

      setFiles((currentFiles) =>
        currentFiles.map((item) => ({
          ...item,
          status: "error" as const,
          resultUrl: undefined,
          errorMessage: message,
        }))
      )
    } finally {
      setIsProcessing(false)
    }
  }


  const downloadSingleFile = (item: FileItem) => {
    if (!item.resultUrl) {
      return
    }

    downloadImage(item.resultUrl, getOutputFileName(item.file.name, format))
  }

  const downloadAllReadyFiles = () => {
    successfulFiles.forEach((item, index) => {
      window.setTimeout(() => {
        if (item.resultUrl) {
          downloadImage(item.resultUrl, getOutputFileName(item.file.name, format))
        }
      }, index * DOWNLOAD_DELAY_MS)
    })
  }

  const clearFiles = () => {
    files.forEach((item) => URL.revokeObjectURL(item.originalPreview))
    setFiles([])
    setValidationErrors([])
  }

  const controlsDisabled =
    !hasFiles || isProcessing || serviceHealth.status === "unavailable"


  return (
    <div className="min-h-screen bg-neutral-900 px-6 py-6 text-neutral-100">
      <div className="mx-auto flex max-w-7xl flex-col gap-5">

        <header className="rounded-xl border border-neutral-700/60 bg-neutral-800/70 p-5 shadow-lg">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-white text-neutral-900">
                <Sparkles className="h-5 w-5" />
              </span>
              <div>
                <h1 className="text-xl font-semibold text-neutral-50">
                  Утилиты изображений
                </h1>
                <p className="text-sm text-neutral-400">
                  Удаление фона у товарных фотографий
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <label className="flex flex-col gap-1 text-xs font-medium text-neutral-400">
                Формат результата
                <select
                  value={format}
                  onChange={(event) =>
                    setFormat(event.target.value as OutputFormat)
                  }
                  disabled={!hasFiles || isProcessing}
                  className="h-10 min-w-28 rounded-lg border border-neutral-600 bg-neutral-700 px-3 text-sm font-medium text-neutral-100 outline-none transition focus:border-neutral-400 focus:ring-2 focus:ring-neutral-500/40 disabled:cursor-not-allowed disabled:bg-neutral-800 disabled:text-neutral-500"
                >
                  <option value="webp">WEBP</option>
                  <option value="png">PNG</option>
                  <option value="jpeg">JPEG</option>
                </select>
              </label>

              <button
                type="button"
                onClick={processAllFiles}
                disabled={controlsDisabled}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-white px-4 text-sm font-medium text-neutral-900 transition hover:bg-neutral-200 disabled:cursor-not-allowed disabled:bg-neutral-700 disabled:text-neutral-500"
              >
                {isProcessing ? (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-neutral-400 border-t-neutral-800" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                Обработать все
              </button>

              <button
                type="button"
                onClick={downloadAllReadyFiles}
                disabled={!successfulFiles.length || isProcessing}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-neutral-600 bg-neutral-700/60 px-4 text-sm font-medium text-neutral-200 transition hover:bg-neutral-600 disabled:cursor-not-allowed disabled:bg-neutral-800 disabled:text-neutral-500"
              >
                <ArrowDownTray className="h-4 w-4" />
                Скачать готовые
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-neutral-700/60 px-3 py-1 text-neutral-300">
              Файлов: {files.length}
            </span>
            <span className="rounded-full bg-neutral-700/60 px-3 py-1 text-neutral-300">
              В очереди: {queuedCount}
            </span>
            <span className="rounded-full bg-emerald-900/40 px-3 py-1 text-emerald-300">
              Готово: {successfulFiles.length}
            </span>
            <span className="rounded-full bg-red-900/40 px-3 py-1 text-red-300">
              Ошибок: {failedCount}
            </span>
          </div>
        </header>

        {serviceHealth.status !== "ready" ? (
          <div
            className={[
              "rounded-xl border px-4 py-3 text-sm shadow-sm",
              serviceHealth.status === "checking"
                ? "border-neutral-700/60 bg-neutral-800/70 text-neutral-400"
                : "border-amber-800/50 bg-amber-900/30 text-amber-300",
            ].join(" ")}
          >
            {serviceHealth.status === "checking"
              ? "Проверяю локальный rembg CLI…"
              : serviceHealth.error}
          </div>
        ) : null}

        <section
          onDragEnter={(event) => {
            event.preventDefault()
            if (!isProcessing) {
              setIsDragging(true)
            }
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={(event) => {
            if (event.currentTarget === event.target) {
              setIsDragging(false)
            }
          }}
          onDrop={(event) => {
            event.preventDefault()
            setIsDragging(false)
            addFiles(event.dataTransfer.files)
          }}
          onClick={() => {
            if (!isProcessing) {
              inputRef.current?.click()
            }
          }}
          role="button"
          tabIndex={isProcessing ? -1 : 0}
          onKeyDown={(event) => {
            if ((event.key === "Enter" || event.key === " ") && !isProcessing) {
              event.preventDefault()
              inputRef.current?.click()
            }
          }}
          className={[
            "rounded-xl border border-dashed shadow-sm transition-all duration-200",
            hasFiles
              ? "bg-neutral-800/50 p-4"
              : "flex min-h-[360px] items-center justify-center bg-neutral-800/50 p-8",
            isDragging
              ? "border-white/60 bg-neutral-700/50"
              : "border-neutral-600",
            isProcessing ? "pointer-events-none opacity-70" : "cursor-pointer",
          ].join(" ")}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            disabled={isProcessing}
            onChange={(event) => {
              if (event.target.files) {
                addFiles(event.target.files)
                event.target.value = ""
              }
            }}
            className="hidden"
          />

          <div
            className={[
              "flex w-full items-center gap-4",
              hasFiles ? "justify-start" : "max-w-lg flex-col text-center",
            ].join(" ")}
          >
            <span
              className={[
                "flex shrink-0 items-center justify-center rounded-lg bg-neutral-700/60 text-neutral-400",
                hasFiles ? "h-12 w-12" : "h-16 w-16",
              ].join(" ")}
            >
              <CloudArrowUp className={hasFiles ? "h-6 w-6" : "h-8 w-8"} />
            </span>

            <div className={hasFiles ? "text-left" : ""}>
              <h2
                className={[
                  "font-medium text-neutral-200",
                  hasFiles ? "text-sm" : "text-lg",
                ].join(" ")}
              >
                Перетащите фотографии товаров сюда или кликните для выбора
              </h2>
              <p className="mt-1 text-sm text-neutral-500">
                PNG, JPG, WEBP до 10 МБ на файл
              </p>
            </div>
          </div>
        </section>

        {validationErrors.length ? (
          <div className="rounded-xl border border-red-800/50 bg-red-900/30 p-4 text-sm text-red-300 shadow-sm">
            {validationErrors.map((error) => (
              <p key={error}>{error}</p>
            ))}
          </div>
        ) : null}

        {hasFiles ? (
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {files.map((item) => (
              <FileCard
                key={item.id}
                item={item}
                isLocked={isProcessing}
                onRemove={removeFile}
                onDownload={downloadSingleFile}
              />
            ))}
          </section>
        ) : null}

        {hasFiles && !isProcessing ? (
          <button
            type="button"
            onClick={clearFiles}
            className="mx-auto inline-flex h-10 items-center gap-2 rounded-lg border border-neutral-700/60 bg-neutral-800/70 px-4 text-sm font-medium text-neutral-400 shadow-sm transition hover:border-red-800/50 hover:bg-red-900/30 hover:text-red-300"
          >
            <Trash className="h-4 w-4" />
            Очистить список
          </button>
        ) : null}
      </div>
    </div>
  )
}

export default RemoveBackgroundPage

export const config = defineRouteConfig({
  label: "Удаление фона",
  icon: Sparkles,
})