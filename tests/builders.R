# Run from the project root: Rscript tests/builders.R
suppressMessages(library(jsonlite))

test_builders <- function() {
  root <- normalizePath(".")
  old <- getwd()
  dir <- tempfile("ggtinker-builders-")
  dir.create(file.path(dir, "topics", "src"), recursive = TRUE)
  on.exit({ setwd(old); unlink(dir, recursive = TRUE) }, add = TRUE)
  setwd(dir)
  dir.create("scripts")
  file.copy(file.path(root, "scripts", "argument_help.R"), "scripts")
  source_topic <- function(id, invalid = FALSE, aes = NULL) {
    fn <- list(name = "geom_point")
    fn$aes <- aes
    if (invalid) fn$choices <- list(not_an_argument = list("x"))
    write_json(list(builder = "auto", id = id, title = id, functions = list(fn),
                    plot = list("ggplot(mpg, aes(displ, hwy))", "$fn")),
               file.path("topics", "src", paste0(id, ".src.json")), auto_unbox = TRUE)
  }
  source_topic("aaa", aes = "auto")
  source_topic("zzz", invalid = TRUE)
  outputs <- file.path("topics", c("aaa.json", "zzz.json", "stale.json"))
  for (file in outputs) writeLines("previous output", file)
  script <- file.path(root, "scripts", "build_topics.R")
  status <- system2(file.path(R.home("bin"), "Rscript"), shQuote(script), stdout = "build.log", stderr = "build.log")
  stopifnot("invalid hints must fail the build" = status != 0,
            "failed validation must preserve every existing output" =
              all(vapply(outputs, function(f) identical(readLines(f), "previous output"), NA)))
  for (ids in list("not-a-topic", c("aaa", "not-a-topic"))) {
    status <- system2(file.path(R.home("bin"), "Rscript"), c(shQuote(script), ids), stdout = "build.log", stderr = "build.log")
    stopifnot("unknown topics must fail even alongside a valid topic" = status != 0,
              "unknown topics must be identified" = any(grepl("Unknown auto-built topic(s): not-a-topic", readLines("build.log"), fixed = TRUE)),
              "unknown topics must not overwrite existing output" =
                all(vapply(outputs, function(f) identical(readLines(f), "previous output"), NA)))
  }
  unlink("topics/src/zzz.src.json")
  status <- system2(file.path(R.home("bin"), "Rscript"), shQuote(script), stdout = "build.log", stderr = "build.log")
  stopifnot("valid generation must succeed" = status == 0,
            "valid output must be generated" = identical(read_json("topics/aaa.json")$id, "aaa"),
            "stale output must only be removed after validation succeeds" = !file.exists("topics/stale.json"))
  aesthetics <- function() {
    args <- read_json("topics/aaa.json")$functions[[1]]$args
    vapply(Filter(function(a) a$kind == "aes", args), `[[`, "", "name")
  }
  stopifnot("aes: auto must infer real aesthetics" = all(c("colour", "size", "shape") %in% aesthetics()),
            "auto must not become an aesthetic" = !"auto" %in% aesthetics())
  for (aes in list(list("colour", "size"), FALSE)) {
    source_topic("aaa", aes = aes)
    status <- system2(file.path(R.home("bin"), "Rscript"), c(shQuote(script), "aaa"), stdout = "build.log", stderr = "build.log")
    expected <- if (isFALSE(aes)) character() else unlist(aes)
    stopifnot("explicit and disabled aesthetics must build" = status == 0,
              "explicit and disabled aesthetics must be preserved" = setequal(aesthetics(), expected))
  }
  cat("builder validation tests passed\n")
}
test_builders()
