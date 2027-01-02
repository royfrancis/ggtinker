# Install the browser's package versions over Pixi's binary dependencies.
versions <- c(ggplot2 = "4.0.3", ggrepel = "0.9.8", ggforce = "0.5.0", ggiraph = "0.9.6", patchwork = "1.3.2")
lib <- file.path(".pixi", "r-library")
dir.create(lib, recursive = TRUE, showWarnings = FALSE)
.libPaths(c(normalizePath(lib), .libPaths()))
matches <- function(pkg) {
  length(find.package(pkg, quiet = TRUE)) > 0 && as.character(packageVersion(pkg)) == versions[[pkg]]
}
needed <- names(versions)[!vapply(names(versions), matches, NA)]
if (length(needed)) {
  options(warn = 2)
  repo <- "https://cloud.r-project.org"
  available <- available.packages(repos = repo, type = "source")
  for (pkg in needed) {
    version <- versions[[pkg]]
    path <- if (pkg %in% rownames(available) && available[pkg, "Version"] == version) "src/contrib" else paste0("src/contrib/Archive/", pkg)
    url <- sprintf("%s/%s/%s_%s.tar.gz", repo, path, pkg, version)
    install.packages(url, lib = lib, repos = NULL, type = "source")
    if (!matches(pkg)) stop("Failed to install ", pkg, " ", version)
  }
}
cat("R packages match webR:", paste(names(versions), versions, collapse = ", "), "\n")
