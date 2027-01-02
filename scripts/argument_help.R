# Read the documentation shipped with the same installed packages used to infer signatures.
rd_tag <- function(node) attr(node, "Rd_tag", exact = TRUE)
rd_nodes <- function(nodes, tag) Filter(function(node) identical(rd_tag(node), tag), nodes)

rd_paragraphs <- function(fragment) {
  lines <- capture.output(tools::Rd2txt(structure(fragment, class = "Rd"), fragment = TRUE))
  text <- paste(lines, collapse = "\n")
  text <- gsub(".\b", "", text)
  text <- strsplit(text, "\n[[:blank:]]*\n+")[[1]]
  text <- trimws(gsub("[[:space:]]+", " ", text))
  text[nzchar(text)]
}

short_help <- function(text) {
  if (!length(text)) return(NULL)
  first <- text[[1]]
  if (endsWith(first, ":") && length(text) > 1) first <- paste(first, text[[2]])
  if (nchar(first) <= 480) return(first)
  clipped <- sub(" [^ ]*$", "", substr(first, 1, 480))
  paste0(clipped, "…")
}

rd_help <- local({
  packages <- new.env(parent = emptyenv())
  cache <- new.env(parent = emptyenv())
  function(topic, pkg = "ggplot2") {
    if (!exists(pkg, packages, inherits = FALSE)) {
      db <- tools::Rd_db(pkg)
      aliases <- lapply(db, function(rd) trimws(unlist(rd_nodes(rd, "\\alias"))))
      packages[[pkg]] <- list(db = db, index = setNames(rep(names(db), lengths(aliases)), unlist(aliases)))
    }
    docs <- packages[[pkg]]
    file <- unname(docs$index[topic])
    if (is.na(file)) return(NULL)
    key <- paste(pkg, file)
    if (!exists(key, cache, inherits = FALSE)) {
      rd <- docs$db[[file]]
      arguments <- list()
      for (item in rd_nodes(unlist(rd_nodes(rd, "\\arguments"), recursive = FALSE), "\\item")) {
        names <- trimws(strsplit(paste(unlist(item[[1]]), collapse = ""), ",", fixed = TRUE)[[1]])
        help <- short_help(rd_paragraphs(item[[2]]))
        if (!is.null(help)) for (name in names) arguments[[name]] <- help
      }
      sections <- rd_nodes(rd, "\\section")
      section_titles <- vapply(sections, function(s) trimws(paste(unlist(s[[1]]), collapse = "")), "")
      sections <- setNames(lapply(sections, function(s) rd_paragraphs(s[[2]])), section_titles)
      descriptions <- rd_nodes(rd, "\\description")
      details <- rd_nodes(rd, "\\details")
      cache[[key]] <- list(
        arguments = arguments,
        description = unlist(lapply(descriptions, rd_paragraphs)),
        details = unlist(lapply(details, rd_paragraphs)),
        sections = sections
      )
    }
    cache[[key]]
  }
})

# Style aesthetics are normally listed on geom pages but explained on shared help pages.
shared_aes_help <- function(name) {
  if (name %in% c("colour", "color", "fill", "alpha")) {
    docs <- rd_help("aes_colour_fill_alpha")
    return(short_help(docs$sections[[if (name == "alpha") "Alpha" else "Colour and fill"]]))
  }
  size_sections <- c(linetype = "Linetype", linewidth = "Linewidth and stroke", stroke = "Linewidth and stroke",
                     size = "Size", shape = "Shape")
  if (name %in% names(size_sections)) return(short_help(rd_help("aes_linetype_size_shape")$sections[[size_sections[[name]]]]))
  if (name == "group") return(short_help(rd_help("aes_group_order")$description))
  if (name %in% c("hjust", "vjust")) return(short_help(rd_help("geom_text")$sections$Alignment))
  if (name == "fontface") return(rd_help("element_text")$arguments$face)
  if (name == "subgroup") return(short_help(rd_help("geom_polygon")$description))
  # The geom_tile size documentation and the weighted calculations in geom_bar and geom_density.
  if (name == "width") return("The size of the element along the x dimension.")
  if (name == "height") return("The size of the element along the y dimension.")
  if (name == "weight") return("The weight assigned to each observation in the statistical calculation.")
  rd_help("element_text")$arguments[[name]]
}

argument_help <- function(name, pages, aesthetic = FALSE) {
  for (doc in pages) if (!is.null(doc$arguments[[name]])) return(doc$arguments[[name]])
  if (!aesthetic) return(NULL)
  for (doc in pages) {
    # Prefer prose about the actual layer over a generic explanation. Ignore generated lists of aesthetics.
    prose <- as.character(unlist(c(doc$description, doc$details, doc$sections), use.names = FALSE))
    prose <- prose[!grepl("understands the following aesthetics|^•|^Learn more", prose)]
    mentions <- grepl(paste0("'", name, "'"), chartr("‘’", "''", prose), fixed = TRUE) |
      grepl(paste0(name, " aesthetic"), prose, fixed = TRUE)
    if (any(mentions)) return(short_help(prose[mentions]))
  }
  shared_aes_help(name)
}
