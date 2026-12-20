import type { z } from 'zod'
import type { GenerateTextOptions, GenerateTextResult, StreamTextOptions, StreamTextResult } from '../types.js'

/** `generateText` options carrying a Zod schema. */
export type GenerateTextSchemaOptions<T> = GenerateTextOptions<T> & { schema: z.ZodType<T> }

/** `generateText` with a schema and blocking approvals: the result resolves `output`. */
export type GenerateTextBlockingOptions<T> = GenerateTextSchemaOptions<T> & { approvals?: 'blocking' }

/** Result of `GenerateTextBlockingOptions`. */
export type GenerateTextBlockingResult<T> = GenerateTextResult<T> & { output: T }

/** `streamText` options carrying a Zod schema. */
export type StreamTextSchemaOptions<T> = StreamTextOptions<T> & { schema: z.ZodType<T> }

/** `streamText` with a schema and blocking approvals: `consume()` resolves the output. */
export type StreamTextBlockingOptions<T> = StreamTextSchemaOptions<T> & { approvals?: 'blocking' }

/** Result of `StreamTextBlockingOptions`. */
export type StreamTextBlockingResult<T> = StreamTextResult<T> & {
  output: Promise<T>
  consume(): Promise<GenerateTextResult<T> & { output: T }>
}
