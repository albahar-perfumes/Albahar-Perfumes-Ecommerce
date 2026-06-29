declare const page: number = window.location.pathname.split('/').pop() || 1;

h1({children: `Products - Page ${page}`})

<div>
  <nav>
    <ul>
      {Array.from({length: 5}, (_, i) => i + 1).map(pageNum => (
        <li>
          <button
data-testid={`page-${pageNum}`}
          onClick={() => window.history.pushState(null, ``, `/admin/products?page=${pageNum}`)}>
            {pageNum}
          </button>
        </li>
      ))}
    </ul>
  </nav>
</div>

<div>
  {productList.map(product => (
    <div key={product.id}>
      <h2>{product.name_ar}</h2>
      {/* ... rest of product display ... *}*/
    </div>
  ))}
</div>